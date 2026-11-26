import { Hono } from 'hono';
import { APP_VERSION } from '../config';

export const healthRoutes = new Hono().get('/api/health', (c) =>
  c.json({ ok: true, app: 'faculdoug', version: APP_VERSION }),
);
