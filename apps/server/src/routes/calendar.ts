import { calendarQuery } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';

export function calendarRoutes(ctx: AppContext) {
  return new Hono().get('/api/calendar', async (c) => {
    const result = await calendarQuery(ctx.db, c.req.query('month') ?? '');
    return result ? c.json(result) : c.json({ error: 'invalid_query' }, 400);
  });
}
