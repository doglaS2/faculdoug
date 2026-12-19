// Quadro de tarefas (add-task-board design §6): rotas do aluno sobre o banco dele.
import {
  boardCardQuery,
  boardQuery,
  createBoardCard,
  patchBoardCard,
  removeBoardCard,
  type BoardCardDetail,
  type BoardResponse,
  type BoardWriteError,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

const nowSec = () => Math.floor(Date.now() / 1000);

/** `YYYY-MM-DD` de um dia que existe no calendário (mesma regra de `routes/notes.ts`). */
const isRealDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const isHttpUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

// Validação de §6: tamanhos, esquemas de URL e colunas.
const WORK = ['todo', 'doing', 'blocked', 'ready'] as const;
const COLUMNS = [...WORK, 'delivered', 'expired'] as const;
const Due = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .strict();
const fields = {
  title: z.string().trim().min(1).max(200),
  due: Due.nullable(),
  courseId: z.number().int().positive().nullable(),
  description: z.string().max(5000),
  steps: z.array(z.object({ text: z.string().trim().min(1).max(200), done: z.boolean() }).strict()).max(50),
  links: z.array(z.object({ label: z.string().max(200), url: z.string().trim().max(2000).refine(isHttpUrl) }).strict()).max(20),
  observations: z.string().max(5000),
};
const CreateBody = z
  .object({
    ...fields,
    due: fields.due.optional(),
    courseId: fields.courseId.optional(),
    column: z.enum(WORK).optional(),
    description: fields.description.optional(),
    steps: fields.steps.optional(),
    links: fields.links.optional(),
    observations: fields.observations.optional(),
  })
  .strict();
const PatchBody = z
  .object({
    ...fields,
    column: z.enum(COLUMNS),
    afterId: z.number().int().positive().nullable(),
    hidden: z.boolean(),
    notes: z.string().max(5000),
  })
  .partial()
  .strict();

/** Id só com dígitos; o resto é 404 (como `routes/notes.ts`). */
const parseId = (raw: string): number | null => (/^\d{1,15}$/.test(raw) ? Number(raw) : null);

const STATUS: Record<BoardWriteError, 400 | 404 | 409> = {
  invalid_body: 400,
  not_found: 404,
  move_not_allowed: 409,
  read_only: 409,
  not_own: 409,
  card_limit: 409,
};
const fail = (c: Context, error: BoardWriteError) => c.json({ error }, STATUS[error]);

export function boardRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/board', async (c) => {
      const semestres = c.req.query('semestres');
      if (semestres !== undefined && semestres !== 'anteriores') return c.json({ error: 'invalid_query' }, 400);
      return c.json<BoardResponse>(await boardQuery(ctx.db, nowSec(), semestres === 'anteriores' ? 'past' : 'current'));
    })
    .get('/api/board/cards/:id', async (c) => {
      const id = parseId(c.req.param('id'));
      if (id === null) return fail(c, 'not_found');
      const result = await boardCardQuery(ctx.db, id, nowSec());
      return typeof result === 'string' ? fail(c, result) : c.json<BoardCardDetail>(result);
    })
    .post('/api/board/cards', async (c) => {
      const parsed = CreateBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return fail(c, 'invalid_body');
      const result = await createBoardCard(ctx.db, parsed.data, nowSec());
      return typeof result === 'string' ? fail(c, result) : c.json<BoardCardDetail>(result, 201);
    })
    .patch('/api/board/cards/:id', async (c) => {
      const id = parseId(c.req.param('id'));
      if (id === null) return fail(c, 'not_found');
      const parsed = PatchBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return fail(c, 'invalid_body');
      const result = await patchBoardCard(ctx.db, id, parsed.data, nowSec());
      return typeof result === 'string' ? fail(c, result) : c.json<BoardCardDetail>(result);
    })
    .delete('/api/board/cards/:id', async (c) => {
      const id = parseId(c.req.param('id'));
      if (id === null) return fail(c, 'not_found');
      const result = await removeBoardCard(ctx.db, id, nowSec());
      return result === 'deleted' ? c.body(null, 204) : fail(c, result);
    });
}
