import { linksQuery, updateLink, type LinksResponse } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

const nowSec = () => Math.floor(Date.now() / 1000);

const LinkBody = z
  .object({ moodleCourseId: z.number().int().positive(), guriPlanoId: z.number().int().positive().nullable() })
  .strict();

/** Vínculos GURI↔Moodle (design.md §7.4). */
export function linksRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/links', async (c) => c.json<LinksResponse>(await linksQuery(ctx.db, nowSec())))
    .put('/api/links', async (c) => {
      const parsed = LinkBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const error = await updateLink(ctx.db, parsed.data);
      if (error === 'plano_already_linked') return c.json({ error }, 409);
      if (error) return c.json({ error: 'not_found' }, 404);
      return c.json<LinksResponse>(await linksQuery(ctx.db, nowSec()));
    });
}
