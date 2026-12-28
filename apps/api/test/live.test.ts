import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';

import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shopA: TestShop;
let shopB: TestShop;

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shopA = await tools.openShop('Mama Chidi');
  shopB = await tools.openShop('Bala Phones');
});
afterEach(() => api.close());

describe('GET /live', () => {
  const sockets: WebSocket[] = [];
  afterEach(() => sockets.splice(0).forEach((socket) => socket.terminate()));

  async function connect(hello?: unknown) {
    const messages: { type: string; [key: string]: unknown }[] = [];
    let closed: number | undefined;
    const socket = await api.app.injectWS(
      '/live',
      {},
      {
        onInit: (ws) => {
          ws.on('message', (data) => messages.push(JSON.parse(String(data))));
          ws.on('close', (code) => (closed = code));
        },
      },
    );
    sockets.push(socket);
    if (hello !== undefined) socket.send(JSON.stringify(hello));
    return { socket, messages, closed: () => closed };
  }

  async function listen(token: string) {
    const phone = await connect({ type: 'hello', token });
    await expect.poll(() => phone.messages).toEqual([{ type: 'ready' }]);
    phone.messages.length = 0;
    return phone;
  }

  it('tells every phone in the shop, and nobody else', async () => {
    const owner = await listen(shopA.token);
    const staff = await listen(await tools.addStaff(shopA.id));
    const other = await listen(shopB.token);
    await tools.pay(shopA.number);
    await tools.processAll();

    const [payment] = (await tools.get('/payments', shopA.token)).body.payments;
    const message = { type: 'payment.received', paymentId: payment.id, amountKobo: 500_000 };
    await expect.poll(() => owner.messages).toEqual([message]);
    await expect.poll(() => staff.messages).toEqual([message]);

    // Proves shop B's phone was listening all along.
    await tools.pay(shopB.number);
    await tools.processAll();
    await expect.poll(() => other.messages.length).toBe(1);
    expect(other.messages[0]!.paymentId).not.toBe(payment.id);
    expect(owner.messages).toHaveLength(1);
  });

  it('tells only owners about a withdrawal', async () => {
    const owner = await listen(shopA.token);
    const staff = await listen(await tools.addStaff(shopA.id));
    await api.live.announce(shopA.id, { type: 'withdrawal.updated', withdrawalId: 'w1' });
    await api.live.announce(shopA.id, { type: 'sale.updated', saleId: 's1' });
    const sale = { type: 'sale.updated', saleId: 's1' };
    await expect.poll(() => staff.messages).toEqual([sale]);
    await expect
      .poll(() => owner.messages)
      .toEqual([{ type: 'withdrawal.updated', withdrawalId: 'w1' }, sale]);
  });

  it('says it once when the webhook comes twice', async () => {
    const owner = await listen(shopA.token);
    await tools.pay(shopA.number, { duplicate: true });
    await tools.processAll();
    await tools.pay(shopA.number, { amountKobo: 700 });
    await tools.processAll();
    await expect.poll(() => owner.messages.at(-1)?.amountKobo).toBe(700);
    expect(owner.messages).toHaveLength(2);
  });

  it('says nothing when the transaction is rolled back', async () => {
    const owner = await listen(shopA.token);
    // Fails at the very last moment, when the database commits.
    await api.owner.query(`
      create function break_it() returns trigger language plpgsql as $$
      begin raise exception 'Power cut'; end $$;
      create constraint trigger power_cut after insert on payments
        deferrable initially deferred for each row execute function break_it();`);
    await tools.pay(shopA.number);
    await tools.processAll();
    expect((await tools.get('/payments', shopA.token)).body.payments).toEqual([]);
    expect(owner.messages).toEqual([]);

    await api.owner.query('drop trigger power_cut on payments');
    await tools.processAll();
    await expect.poll(() => owner.messages).toHaveLength(1);
  });

  it('only speaks after the payment can be read', async () => {
    const phone = await listen(shopA.token);
    const found = new Promise((resolve) =>
      phone.socket.on('message', async (data) => {
        const { paymentId } = JSON.parse(String(data));
        resolve((await tools.get(`/payments/${paymentId}`, shopA.token)).status);
      }),
    );
    await tools.pay(shopA.number);
    await tools.processAll();
    expect(await found).toBe(200);
  });

  it.each([
    ['a bad token', { type: 'hello', token: 'nonsense' }],
    ['something else first', { type: 'payment.received' }],
    ['a list', []],
  ])('closes on %s', async (_, hello) => {
    const phone = await connect(hello);
    await expect.poll(phone.closed).toBe(4401);
    expect(phone.messages).toEqual([]);
  });

  it('closes a phone that never says who it is', async () => {
    const quick = await createTestApp({}, { helloMs: 50 });
    try {
      await quick.app.ready();
      let closed: number | undefined;
      await quick.app.injectWS(
        '/live',
        {},
        {
          onInit: (ws) => void ws.on('close', (code) => (closed = code)),
        },
      );
      await expect.poll(() => closed).toBe(4401);
    } finally {
      await quick.close();
    }
  });

  it('stops a phone that signed out, before it hears another amount', async () => {
    const phone = await listen(shopA.token);
    await api.call('POST', '/auth/logout', { refreshToken: shopA.refreshToken });
    await tools.pay(shopA.number);
    await tools.processAll();
    await expect.poll(phone.closed).toBe(4401);
    expect(phone.messages).toEqual([]);
  });

  it('stops staff who were removed', async () => {
    const phone = await listen(await tools.addStaff(shopA.id));
    await api.pool.query(`update memberships set status = 'removed' where role = 'staff'`);
    await tools.pay(shopA.number);
    await tools.processAll();
    await expect.poll(phone.closed).toBe(4401);
    expect(phone.messages).toEqual([]);
  });

  it('never writes a token to the logs', async () => {
    await listen(shopA.token);
    expect(api.logs.join('')).not.toContain(shopA.token);
  });
});
