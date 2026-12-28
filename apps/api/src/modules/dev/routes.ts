import { randomBytes } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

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

  const timers = new Set<NodeJS.Timeout>();
  app.addHook('onClose', async () => timers.forEach((timer) => clearTimeout(timer)));

  app.post('/dev/simulate-payment', async (request, reply) => {
    const { duplicate, delaySeconds, badSignature, ...payment } = parse(paymentBody, request.body);
    const reference = `SIM-${randomBytes(6).toString('hex').toUpperCase()}`;

    // Goes through the real webhook route, signature check and all.
    const deliver = async () => {
      const { body, headers } = simulator.paymentWebhook(
        `evt_${reference}`,
        { ...payment, reference, paidAt: new Date().toISOString() },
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
