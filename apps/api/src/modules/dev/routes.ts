import { randomBytes } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { addDays, lagosDay } from '@chakam/shared';
import { parse } from '../../errors';
import { payoutModes, type Simulator } from '../../providers/simulator';

const paymentBody = z.object({
  accountNumber: z.string().regex(/^\d{10}$/),
  amountKobo: z.int().positive(),
  senderName: z.string().default('Tunde Bakare'),
  senderBank: z.string().default('OPay'),
  /** Sends the same webhook twice, at the same moment. */
  duplicate: z.boolean().default(false),
  delaySeconds: z.int().min(0).max(300).default(0),
  badSignature: z.boolean().default(false),
});

const simulatorBody = z.object({
  available: z.boolean().optional(),
  payouts: z.enum(payoutModes).optional(),
});

/** For breaking things on purpose. Never loaded in production or on the public demo. */
export function devRoutes(
  app: FastifyInstance,
  { simulator, eveningPayouts }: { simulator: Simulator; eveningPayouts: () => Promise<void> },
) {
  /** Does what the job does at 8:00 PM. */
  app.post('/dev/evening-payouts', async (_request, reply) => {
    await eveningPayouts();
    return reply.code(204).send();
  });

  app.post('/dev/simulator', async (request, reply) => {
    const { available, payouts } = parse(simulatorBody, request.body);
    simulator.available = available ?? simulator.available;
    simulator.payouts = payouts ?? simulator.payouts;
    return reply.code(204).send();
  });

  app.post('/dev/reject-payout', async (request, reply) => {
    await simulator.rejectPayout(
      parse(z.object({ reference: z.string() }), request.body).reference,
    );
    return reply.code(204).send();
  });

  /** One lost webhook and one invented payment, dated yesterday, for reconciliation to find. */
  app.post('/dev/break-books', async (request) => {
    const { accountNumber } = parse(paymentBody.pick({ accountNumber: true }), request.body);
    const day = addDays(lagosDay(Date.now()), -1);
    const make = (amountKobo: number, minute: number) => ({
      accountNumber,
      amountKobo,
      reference: `SIM-${randomBytes(6).toString('hex').toUpperCase()}`,
      senderName: 'Tunde Bakare',
      senderBank: 'OPay',
      paidAt: new Date(`${day}T12:${minute}:00+01:00`),
    });
    const tell = (payment: ReturnType<typeof make>) =>
      simulator.deliver(
        simulator.paymentWebhook({ ...payment, paidAt: payment.paidAt.toISOString() }),
      );

    for (const payment of [make(500_000, 10), make(1_250_000, 11), make(450_000, 12)]) {
      await simulator.takePayment(payment);
      await tell(payment);
    }
    const dropped = make(700_000, 13);
    await simulator.takePayment(dropped);
    const invented = make(180_000, 14);
    await tell(invented);
    return { day, dropped: dropped.reference, invented: invented.reference };
  });

  const timers = new Set<NodeJS.Timeout>();
  app.addHook('onClose', async () => timers.forEach((timer) => clearTimeout(timer)));

  app.post('/dev/simulate-payment', async (request, reply) => {
    const { duplicate, delaySeconds, badSignature, ...payment } = parse(paymentBody, request.body);
    const reference = `SIM-${randomBytes(6).toString('hex').toUpperCase()}`;

    // Goes through the real webhook route, signature check and all.
    const deliver = async () => {
      const paidAt = new Date();
      // A bad signature means it did not come from the provider, so the provider has no record of it.
      if (!badSignature) await simulator.takePayment({ ...payment, reference, paidAt });
      const { body, headers } = simulator.paymentWebhook(
        { ...payment, reference, paidAt: paidAt.toISOString() },
        { badSignature },
      );
      const send = () =>
        app.inject({ method: 'POST', url: '/webhooks/simulator', payload: body, headers });
      const replies = await Promise.all(duplicate ? [send(), send()] : [send()]);
      return replies.map((response) => response.statusCode);
    };

    if (delaySeconds === 0) return { reference, replies: await deliver() };
    const timer = setTimeout(() => {
      timers.delete(timer);
      deliver().catch((error) => app.log.error({ err: error }, 'Late payment failed'));
    }, delaySeconds * 1000);
    timers.add(timer);
    return reply.code(202).send({ reference });
  });
}
