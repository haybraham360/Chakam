import files from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** Online, the admin page comes from the API, so its sign-in cookie never crosses websites. */
export function adminPage(app: FastifyInstance, folder: string) {
  app.register(files, {
    root: folder,
    prefix: '/office/',
    redirect: true,
    setHeaders(reply) {
      reply.header(
        'content-security-policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      reply.header('x-content-type-options', 'nosniff');
      reply.header('referrer-policy', 'no-referrer');
    },
  });
}
