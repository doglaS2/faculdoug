import type { SessionCreated } from '@faculdoug/core';
import { ApiError } from './api';

export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401 && err.code === 'invalid_credentials') return 'Matrícula ou senha incorretas.';
    if (err.status === 401 && err.code === 'captcha_required') {
      return 'O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e tente de novo.';
    }
    if (err.status === 502 && err.code === 'unipampa_unreachable') return 'O Moodle e o GURI não responderam. Tente de novo em alguns minutos.';
    if (err.status === 429 && err.code === 'too_many_attempts') return 'Muitas tentativas. Espere 15 minutos e tente de novo.';
  }
  return 'Algo deu errado. Tente de novo.';
}

/** Aviso de login aceito com uma fonte fora (null quando as duas estão ok). */
export function partialLoginMessage(sources: SessionCreated['sources']): string | null {
  if (sources.moodle === 'unavailable') {
    return 'Entrei no GURI, mas o Moodle não respondeu. As cadeiras e tarefas do Moodle ficam paradas até você entrar de novo.';
  }
  if (sources.guri === 'unavailable') {
    return 'Entrei no Moodle, mas o GURI não respondeu. Frequência, histórico e horas ficam parados até você entrar de novo.';
  }
  if (sources.guri === 'captcha_required') {
    return 'Entrei no Moodle, mas o GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.';
  }
  if (sources.guri === 'invalid_credentials') {
    return 'Entrei no Moodle, mas o GURI recusou a senha. Ele fica parado até você entrar de novo.';
  }
  return null;
}
