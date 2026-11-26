import { hoursQuery, type HoursResponse } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';

export function hoursRoutes(ctx: AppContext) {
  return new Hono().get('/api/hours', async (c) => c.json<HoursResponse>(await hoursQuery(ctx.db)));
}
