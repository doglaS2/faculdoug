import {
  AuthError,
  getMeta,
  HttpTransportError,
  isKnownCmid,
  saveAssignmentView,
  SessionExpired,
  SubmissionError,
  type AssignView,
  type SubmissionFormResponse,
  type SubmissionResult,
  type SubmitForGradingFormResponse,
} from '@faculdoug/core';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { saveAuthProblem, type AppContext } from '../context';

/** Teto do servidor local para o upload (design.md §12). */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

/** `min(maxBytes, 100 MB)`; `maxBytes ≤ 0` (sem limite no Moodle) fica em 100 MB. */
export const uploadLimit = (maxBytes: number) => (maxBytes > 0 ? Math.min(maxBytes, MAX_UPLOAD_BYTES) : MAX_UPLOAD_BYTES);

const nowSec = () => Math.floor(Date.now() / 1000);
const parseCmid = (raw: string): number | null => (/^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : null);

const GradingBody = z.object({ confirm: z.literal(true), acceptStatement: z.boolean() }).strict();

const ERROR_STATUS: Record<SubmissionError['code'], 400 | 409 | 502> = {
  unsupported: 400,
  invalid_file: 400,
  too_many_files: 400,
  statement_required: 400,
  submit_unavailable: 409,
  upload_failed: 502,
  not_persisted: 502,
  not_submitted: 502,
  step_failed: 502,
};

/** Sessão do Moodle no cliente do contexto: restaura pelos cookies quando ainda não há sessão em memória. */
async function ensureMoodle(ctx: AppContext): Promise<void> {
  if (!ctx.moodle.currentSession) await ctx.moodle.restore();
}

/**
 * Erro do Moodle como resposta. `step` é o passo de §12 da leitura que antecede o fluxo
 * (`validate`), para o erro sempre sair com o passo (§16); na leitura avulsa do formulário, nenhum.
 */
async function failure(ctx: AppContext, c: Context, err: unknown, step: 'validate' | 'submit' | null) {
  if (err instanceof SessionExpired) {
    ctx.authProblem = { ...ctx.authProblem, moodle: 'session_expired' };
    await saveAuthProblem(ctx);
    return c.json(step ? { error: 'session_expired', source: 'moodle', step } : { error: 'session_expired', source: 'moodle' }, 401);
  }
  if (err instanceof SubmissionError) return c.json({ error: err.code, step: err.step }, ERROR_STATUS[err.code]);
  const error = err instanceof AuthError ? 'moodle_auth' : err instanceof HttpTransportError ? 'moodle_unreachable' : 'moodle_unexpected';
  return c.json(step ? { error, step } : { error }, 502);
}

export function assignmentsRoutes(ctx: AppContext) {
  const record = (cmid: number, view: AssignView) => saveAssignmentView(ctx.db, cmid, view, nowSec());

  return new Hono()
    .get('/api/assignments/:cmid/submission-form', async (c) => {
      const cmid = parseCmid(c.req.param('cmid'));
      if (cmid === null) return c.json({ error: 'not_found' }, 404);
      if (!(await isKnownCmid(ctx.db, cmid))) return c.json({ error: 'not_found' }, 404);
      try {
        await ensureMoodle(ctx);
        return c.json<SubmissionFormResponse>(await ctx.moodle.getSubmissionForm(cmid));
      } catch (err) {
        return await failure(ctx, c, err, null);
      }
    })
    .post(
      '/api/assignments/:cmid/submission',
      bodyLimit({ maxSize: MAX_UPLOAD_BYTES + 1024 * 1024, onError: (c) => c.json({ error: 'file_too_large' }, 413) }),
      async (c) => {
        const cmid = parseCmid(c.req.param('cmid'));
        if (cmid === null) return c.json({ error: 'not_found' }, 404);
        // Só `cmid` sincronizado (design §8.2 da change harden-pentest-findings), antes de ler o corpo.
        if (!(await isKnownCmid(ctx.db, cmid))) return c.json({ error: 'not_found' }, 404);
        const body = await c.req.parseBody().catch(() => null);
        // Nada vai ao Moodle sem confirm=true (§12).
        if (!body || body.confirm !== 'true') return c.json({ error: 'confirm_required' }, 400);
        const file = body.file;
        if (!(file instanceof File) || file.name === '') return c.json({ error: 'invalid_body' }, 400);
        try {
          await ensureMoodle(ctx);
          // Só leitura até aqui: o formulário decide a declaração e o limite antes de qualquer escrita.
          const form = await ctx.moodle.getSubmissionForm(cmid);
          if (!form.supported) return c.json({ error: 'unsupported', step: 'validate' }, 400);
          if (form.statementOnSave && body.acceptStatement !== 'true') return c.json({ error: 'statement_required' }, 400);
          if (file.size > uploadLimit(form.maxBytes)) return c.json({ error: 'file_too_large' }, 413);
          const view = await ctx.moodle.submitFile(
            cmid,
            { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type || 'application/octet-stream' },
            { author: (await getMeta(ctx.db, 'first_name')) ?? '', acceptStatement: body.acceptStatement === 'true' },
          );
          return c.json<SubmissionResult>({ status: await record(cmid, view) });
        } catch (err) {
          return await failure(ctx, c, err, 'validate');
        }
      },
    )
    // Passo 6 de §12: só GETs (página de status e formulário de confirmação).
    .get('/api/assignments/:cmid/submit-for-grading-form', async (c) => {
      const cmid = parseCmid(c.req.param('cmid'));
      if (cmid === null) return c.json({ error: 'not_found' }, 404);
      if (!(await isKnownCmid(ctx.db, cmid))) return c.json({ error: 'not_found' }, 404);
      try {
        await ensureMoodle(ctx);
        return c.json<SubmitForGradingFormResponse>(await ctx.moodle.getSubmitForGradingForm(cmid));
      } catch (err) {
        return await failure(ctx, c, err, 'submit');
      }
    })
    .post('/api/assignments/:cmid/submit-for-grading', async (c) => {
      const cmid = parseCmid(c.req.param('cmid'));
      if (cmid === null) return c.json({ error: 'not_found' }, 404);
      if (!(await isKnownCmid(ctx.db, cmid))) return c.json({ error: 'not_found' }, 404);
      const raw: unknown = await c.req.json().catch(() => null);
      // Nada vai ao Moodle sem confirm: true (§12); corpo malformado é invalid_body (§7.2).
      if (raw && typeof raw === 'object' && 'confirm' in raw && raw.confirm !== true) return c.json({ error: 'confirm_required' }, 400);
      const parsed = GradingBody.safeParse(raw);
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      try {
        await ensureMoodle(ctx);
        const view = await ctx.moodle.submitForGrading(cmid, { acceptStatement: parsed.data.acceptStatement });
        return c.json<SubmissionResult>({ status: await record(cmid, view) });
      } catch (err) {
        return await failure(ctx, c, err, 'submit');
      }
    });
}
