import { courseDetailQuery, coursesQuery } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';

const nowSec = () => Math.floor(Date.now() / 1000);

export function coursesRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/courses', async (c) => {
      const scope = c.req.query('scope') ?? 'current';
      if (scope !== 'current' && scope !== 'past') return c.json({ error: 'invalid_query' }, 400);
      return c.json(await coursesQuery(ctx.db, scope, nowSec()));
    })
    .get('/api/courses/:id', async (c) => {
      const detail = await courseDetailQuery(ctx.db, c.req.param('id'), nowSec());
      return detail ? c.json(detail) : c.json({ error: 'not_found' }, 404);
    });
}
