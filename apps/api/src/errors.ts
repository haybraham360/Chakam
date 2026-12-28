import { DrizzleQueryError } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';

/** A request we refuse on purpose. The message is shown to people as it is. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const badRequest = 'Check what you entered and try again.';

/** Checks a request body. The reply never repeats what was sent, because it may hold a PIN. */
export function parse<Schema extends z.ZodType>(schema: Schema, body: unknown): z.output<Schema> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const ours = result.error.issues.find((issue) => issue.code === 'custom');
  throw new ApiError(400, 'invalid_request', ours?.message ?? badRequest);
}

/**
 * What is safe to log. Drizzle puts the query's values in its message, such as phone numbers and
 * hashes, so log only the database's own error underneath.
 */
export function causeOf(error: unknown) {
  return error instanceof DrizzleQueryError ? error.cause : error;
}

export function handleErrors(app: FastifyInstance) {
  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof ApiError) {
      const { status, code, message, extra } = error;
      return reply.code(status).send({ error: code, message, ...extra });
    }
    if (error.statusCode === 429) {
      return reply.code(429).send({
        error: 'too_many_requests',
        message: 'Too many tries. Wait a while and try again.',
      });
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: 'invalid_request', message: badRequest });
    }
    request.log.error({ err: causeOf(error) }, 'Request failed');
    return reply
      .code(500)
      .send({ error: 'server_error', message: 'Something went wrong. Try again.' });
  });
}
