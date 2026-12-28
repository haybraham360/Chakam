import type { StaffList } from '@chakam/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';

import { createTestApp, type TestApp } from './app';
import { shopTools, type TestShop } from './shopTools';

const PHONE = '08031112222';

let api: TestApp;
let tools: ReturnType<typeof shopTools>;
let shop: TestShop;
const sockets: WebSocket[] = [];

beforeEach(async () => {
  api = await createTestApp();
  tools = shopTools(api);
  shop = await tools.openShop('Mama Chidi');
});
afterEach(async () => {
  sockets.splice(0).forEach((socket) => socket.terminate());
  await api.close();
});

const invite = (changes: object = {}, token = shop.token) =>
  api.call('POST', '/staff/invites', { name: 'Blessing Ade', phone: PHONE, ...changes }, { token });
const list = async (token = shop.token) => (await tools.get('/staff', token)).body as StaffList;
const remove = (id: string, token = shop.token) =>
  api.call('DELETE', `/staff/${id}`, undefined, { token });
const cancel = (id: string, token = shop.token) =>
  api.call('DELETE', `/staff/invites/${id}`, undefined, { token });
const currentShop = async (token: string) => (await tools.get('/shops/current', token)).body.shop;

async function join() {
  await invite();
  return (await api.signIn(PHONE)).accessToken;
}

async function listen(token: string) {
  const messages: { type: string }[] = [];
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
  socket.send(JSON.stringify({ type: 'hello', token }));
  await expect.poll(() => messages).toEqual([{ type: 'ready' }]);
  return { socket, messages, closed: () => closed };
}

describe('invites', () => {
  it('lists an invite until the person signs in, and then lists them', async () => {
    expect((await invite()).status).toBe(201);
    const before = await list();
    expect(before.staff).toEqual([]);
    expect(before.invites).toMatchObject([{ name: 'Blessing Ade' }]);
    const hours = (Date.parse(before.invites[0]!.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThanOrEqual(48);

    const { accessToken } = await api.signIn(PHONE);
    expect(await currentShop(accessToken)).toMatchObject({ id: shop.id, role: 'staff' });
    const after = await list();
    expect(after.invites).toEqual([]);
    expect(after.staff).toMatchObject([{ name: 'Blessing Ade', activeNow: false }]);
  });

  it('tells the owner’s phone when someone joins', async () => {
    const owner = await listen(shop.token);
    await join();
    await expect.poll(() => owner.messages.at(-1)).toEqual({ type: 'staff.updated' });
  });

  it('is no use after 48 hours', async () => {
    await invite();
    await api.pool.query(`update staff_invites set expires_at = now() - interval '1 second'`);
    expect((await list()).invites).toEqual([]);
    expect(await currentShop((await api.signIn(PHONE)).accessToken)).toBeNull();
  });

  it('is no use after it is cancelled', async () => {
    const { id } = (await invite()).body.invite;
    expect((await cancel(id)).status).toBe(204);
    expect((await cancel(id)).status).toBe(404);
    expect(await currentShop((await api.signIn(PHONE)).accessToken)).toBeNull();
  });

  it('works only for the number it was sent to', async () => {
    await invite();
    expect(await currentShop((await api.signIn()).accessToken)).toBeNull();
  });

  it('replaces the first when the same number is invited twice at once', async () => {
    await Promise.all([invite(), invite({ name: 'Blessing A' })]);
    expect((await list()).invites).toHaveLength(1);
  });

  it('refuses the owner’s own number and people already on the staff', async () => {
    const [me] = (
      await api.pool.query(
        `select phone from users join memberships on user_id = users.id where role = 'owner'`,
      )
    ).rows;
    expect((await invite({ phone: me.phone })).status).toBe(409);
    await join();
    expect((await invite()).status).toBe(409);
  });

  it.each([{ phone: '12345' }, { name: '' }])('refuses %o', async (changes) => {
    expect((await invite(changes)).status).toBe(400);
  });

  it('does not move someone who already has a shop', async () => {
    const other = await tools.openShop('Bala Phones');
    const [me] = (
      await api.pool.query(
        `select phone from users join memberships on user_id = users.id where shop_id = $1`,
        [other.id],
      )
    ).rows;
    await invite({ phone: me.phone });
    const { accessToken } = await api.signIn(me.phone);
    expect(await currentShop(accessToken)).toMatchObject({ id: other.id, role: 'owner' });
  });

  it('does not let staff open their own shop as well', async () => {
    const token = await join();
    const body = { shopName: 'Side Shop', ownerName: 'Blessing Ade', bvn: '22200000001' };
    expect(await api.call('POST', '/shops', body, { token })).toMatchObject({
      status: 409,
      body: { error: 'already_staff' },
    });
  });

  it('keeps each shop’s people to itself', async () => {
    const other = await tools.openShop('Bala Phones');
    const { id } = (await invite()).body.invite;
    expect((await cancel(id, other.token)).status).toBe(404);
    await api.signIn(PHONE);
    const [person] = (await list()).staff;
    expect(await list(other.token)).toEqual({ staff: [], invites: [] });
    expect((await remove(person!.id, other.token)).status).toBe(404);
    expect((await list()).staff).toHaveLength(1);
  });
});

describe('removing someone', () => {
  it('cuts off their requests, sign-in and live connection at once', async () => {
    await invite();
    const { accessToken, refreshToken } = await api.signIn(PHONE);
    const phone = await listen(accessToken);
    expect((await tools.get('/payments', accessToken)).status).toBe(200);
    const [person] = (await list()).staff;
    expect(person!.activeNow).toBe(true);

    expect((await remove(person!.id)).status).toBe(204);
    // The token itself is still good for minutes.
    expect((await tools.get('/payments', accessToken)).status).toBe(401);
    expect((await api.call('POST', '/auth/refresh', { refreshToken })).status).toBe(401);
    await expect.poll(phone.closed).toBe(4401);
    expect((await list()).staff).toEqual([]);
    expect((await remove(person!.id)).status).toBe(404);
  });

  it('leaves them with no shop, until they are invited again', async () => {
    await join();
    await remove((await list()).staff[0]!.id);
    expect(await currentShop((await api.signIn(PHONE)).accessToken)).toBeNull();
    expect(await currentShop(await join())).toMatchObject({ id: shop.id, role: 'staff' });
    expect((await list()).staff).toHaveLength(1);
  });

  it('cannot remove the owner', async () => {
    const { rows } = await api.pool.query(`select id from memberships where role = 'owner'`);
    expect((await remove(rows[0].id)).status).toBe(404);
    expect((await tools.get('/staff', shop.token)).status).toBe(200);
  });

  it('remembers when they were last seen', async () => {
    const phone = await listen(await join());
    phone.socket.terminate();
    await expect.poll(async () => (await list()).staff[0]!.activeNow).toBe(false);
    const { lastSeenAt } = (await list()).staff[0]!;
    expect(Date.now() - Date.parse(lastSeenAt!)).toBeLessThan(10_000);
  });
});
