import { lagosDay, type Activity, type DailyReport } from '@chakam/shared';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Config } from '../../config';
import { parse } from '../../errors';
import { requireAccess } from '../shops/members';
import { dailyReport, listActivity } from './reports';

const reportQuery = z.object({ date: z.iso.date().optional() });
const activityQuery = z.object({ cursor: z.coerce.number().int().positive().optional() });

export function reportRoutes(
  app: FastifyInstance,
  { pool, config }: { pool: Pool; config: Config },
) {
  app.get('/reports/daily', async (request): Promise<DailyReport> => {
    const { shopId } = await requireAccess(pool, config, request, 'see_reports');
    const { date = lagosDay(Date.now()) } = parse(reportQuery, request.query);
    return dailyReport(pool, shopId, date);
  });

  app.get('/activity', async (request): Promise<Activity> => {
    const { shopId } = await requireAccess(pool, config, request, 'see_reports');
    return listActivity(pool, shopId, parse(activityQuery, request.query).cursor);
  });
}
