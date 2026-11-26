import { dashboardQuery } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';

const nowSec = () => Math.floor(Date.now() / 1000);

export function dashboardRoutes(ctx: AppContext) {
  return new Hono().get('/api/dashboard', async (c) => c.json(await dashboardQuery(ctx.db, nowSec())));
}
