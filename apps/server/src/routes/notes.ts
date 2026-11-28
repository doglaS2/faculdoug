import { createNote, notesQuery, patchNote, removeNote, type Note } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

const nowSec = () => Math.floor(Date.now() / 1000);

/** `YYYY-MM-DD` de um dia que existe no calendário. */
const isRealDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

// Validação de design.md §7.4 e F3.1: texto ≤ 2000, cor do enum, posição dentro do mural, data YYYY-MM-DD.
const fields = {
  text: z.string().max(2000),
  color: z.enum(['amarelo', 'rosa', 'lilas', 'verde', 'azul', 'pessego']),
  x: z.number().finite().min(0).max(2400),
  y: z.number().finite().min(0).max(1600),
  courseId: z.number().int().positive().nullable(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(isRealDate)
    .nullable(),
  pinned: z.boolean(),
  done: z.boolean(),
};
const CreateBody = z
  .object({ ...fields, courseId: fields.courseId.optional(), dueDate: fields.dueDate.optional(), pinned: fields.pinned.optional(), done: fields.done.optional() })
  .strict();
const PatchBody = z.object(fields).partial().strict();

const parseId = (raw: string): number | null => (/^\d+$/.test(raw) ? Number(raw) : null);

export function notesRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/notes', async (c) => c.json<Note[]>(await notesQuery(ctx.db)))
    .post('/api/notes', async (c) => {
      const parsed = CreateBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const result = await createNote(ctx.db, parsed.data, nowSec());
      if (typeof result === 'string') return c.json({ error: 'invalid_body' }, 400);
      return c.json<Note>(result);
    })
    .patch('/api/notes/:id', async (c) => {
      const id = parseId(c.req.param('id'));
      if (id === null) return c.json({ error: 'not_found' }, 404);
      const parsed = PatchBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const result = await patchNote(ctx.db, id, parsed.data, nowSec());
      if (result === 'not_found') return c.json({ error: 'not_found' }, 404);
      if (result === 'invalid_course') return c.json({ error: 'invalid_body' }, 400);
      return c.json<Note>(result);
    })
    .delete('/api/notes/:id', async (c) => {
      const id = parseId(c.req.param('id'));
      if (id === null || !(await removeNote(ctx.db, id))) return c.json({ error: 'not_found' }, 404);
      return c.body(null, 204);
    });
}
