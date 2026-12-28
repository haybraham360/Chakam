import { createHash } from 'node:crypto';

import { drizzle } from 'drizzle-orm/node-postgres';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

import { providerEvents } from '../../db/schema';
import { ApiError } from '../../errors';
import type { WebhookProviders } from '../../providers/types';

type Options = {
  pool: Pool;
  providers: WebhookProviders;
  /** Asks the job runner to process an event now. */
  onEventSaved: (eventId: string) => Promise<unknown>;
};

export function webhookRoutes(app: FastifyInstance, { pool, providers, onEventSaved }: Options) {
  // Keep the exact bytes. The signature covers them, and reading JSON and writing it again could
  // change a space or the order of keys. This applies to these routes only.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  for (const [name, provider] of Object.entries(providers)) {
    app.post(`/webhooks/${name}`, async (request, reply) => {
      const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const headers = request.headers as Record<string, string | undefined>;
      if (!provider.verifyWebhook(rawBody, headers)) {
        throw new ApiError(401, 'bad_signature', 'The signature is not right.');
      }

      // It is signed, so it is real. If we cannot read it, keep it for a person to look at.
      let key: string;
      let unreadable = false;
      try {
        key = provider.readWebhook(rawBody).key;
      } catch {
        key = `unreadable:${createHash('sha256').update(rawBody).digest('hex')}`;
        unreadable = true;
      }

      const [saved] = await drizzle(pool)
        .insert(providerEvents)
        .values({
          provider: name,
          eventKey: key,
          rawBody: rawBody.toString('utf8'),
          ...(unreadable && { status: 'needs_review', note: 'unreadable' }),
        })
        .onConflictDoNothing()
        .returning({ id: providerEvents.id });

      if (unreadable) request.log.warn({ provider: name }, 'Saved a webhook we could not read');
      // Not awaited: the event is safely stored, so the provider can have its answer. If this
      // fails, the sweeper finds the event within a minute.
      else if (saved) {
        onEventSaved(saved.id).catch((error) =>
          request.log.warn({ err: error, eventId: saved.id }, 'Left for the sweeper'),
        );
      }
      return reply.code(200).send({ received: true });
    });
  }
}
