import { academicQuery, type AcademicRecordResponse } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';

/** `GET /api/academic` (design.md §7 de add-academic-record), com as proteções de `/api/*`. */
export function academicRoutes(ctx: AppContext) {
  return new Hono().get('/api/academic', async (c) =>
    c.json<AcademicRecordResponse>(await academicQuery(ctx.db)),
  );
}
