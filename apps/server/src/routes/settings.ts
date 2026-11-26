import type { Settings } from '@faculdoug/core';
import { Hono } from 'hono';

/** Configurações da Fase 1: o tema fica no cliente e `hourTargets` só entra na Fase 2. */
export function settingsRoutes() {
  return new Hono().get('/api/settings', (c) => c.json<Settings>({ hourTargets: {} }));
}
