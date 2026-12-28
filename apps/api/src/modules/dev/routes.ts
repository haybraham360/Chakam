import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { parse } from '../../errors';
import type { Simulator } from '../../providers/simulator';

/** For breaking things on purpose. Never loaded in production or on the public demo. */
export function devRoutes(app: FastifyInstance, { simulator }: { simulator: Simulator }) {
  app.post('/dev/simulator', async (request, reply) => {
    simulator.available = parse(z.object({ available: z.boolean() }), request.body).available;
    return reply.code(204).send();
  });
}
