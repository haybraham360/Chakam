import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as Sentry from '@sentry/node';
import Fastify from 'fastify';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { finishReports, startReports } from '../src/reports';
import { createTestApp } from './app';

const sent: string[] = [];
const transport: Sentry.NodeOptions['transport'] = (options) =>
  Sentry.createTransport(options, async ({ body }) => {
    sent.push(typeof body === 'string' ? body : Buffer.from(body).toString('utf8'));
    return { statusCode: 200 };
  });
const logger = startReports('https://key@example.invalid/1', 'production', transport);
const app = Fastify({ logger: { ...logger, stream: { write: () => {} } } });

beforeEach(() => void sent.splice(0));
afterAll(async () => {
  await app.close();
  await finishReports();
});
const reported = async () => {
  await Sentry.flush(2000);
  return sent.join('\n');
};

describe('error reports', () => {
  it('say what went wrong, where, and in which job', async () => {
    app.log.error({ err: new TypeError('No such thing') }, 'Evening payout failed for a shop');
    const text = await reported();
    expect(text).toContain('"type":"TypeError","value":"No such thing"');
    expect(text).toContain('"where":"Evening payout failed for a shop"');
    expect(text).toContain('errorReports.test.ts');
    expect(text).toContain('"environment":"production"');
  });

  it('never say who it happened to', async () => {
    const error = Object.assign(
      new Error('duplicate key for +2348035550142 and account 9012345678'),
      { detail: 'Key (name)=(Chidinma Okafor) already exists', pin: '2580' },
    );
    Sentry.setUser({ id: 'user-1', ip_address: '102.89.1.2' });
    Sentry.addBreadcrumb({ message: 'opened by Ngozi' });
    app.log.error({ err: error, phone: '08035550142', shop: 'Mama Chidi' }, 'Request failed');
    const text = await reported();
    expect(text).toContain('duplicate key for [number] and account [number]');
    for (const secret of [
      '8035550142',
      '9012345678',
      'Chidinma',
      '2580',
      'user-1',
      '102.89',
      'Ngozi',
      'Mama Chidi',
      '"contexts"',
      '"server_name"',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('include problems without an error, such as books that do not balance', async () => {
    app.log.error({ day: '2026-12-28', problems: 2 }, 'The books need attention');
    expect(await reported()).toContain('"message":"The books need attention"');
  });

  it('leave out warnings, which are part of normal life', async () => {
    app.log.warn({ err: new Error('slow') }, 'Left for the sweeper');
    expect(await reported()).toBe('');
  });
});

describe('the admin page online', () => {
  it('comes from the API, and may run only its own code', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'chakam-admin-'));
    writeFileSync(join(folder, 'index.html'), '<title>Chakam admin</title>');
    const api = await createTestApp({ ADMIN_PAGE: folder });
    try {
      const page = await api.app.inject({ url: '/office/' });
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('Chakam admin');
      expect(page.headers['content-security-policy']).toContain("default-src 'self'");
      expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect((await api.app.inject({ url: '/office/..%2f..%2fpackage.json' })).statusCode).not.toBe(
        200,
      );
      expect((await api.app.inject({ url: '/admin/me' })).statusCode).toBe(401);
    } finally {
      await api.close();
    }
  });
});
