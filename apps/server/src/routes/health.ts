import { Hono } from 'hono';

// Sem a versão (design §6.3 da change harden-pentest-findings): os leitores usam só `ok` e `app`.
export const healthRoutes = new Hono().get('/api/health', (c) => c.json({ ok: true, app: 'faculdoug' }));
