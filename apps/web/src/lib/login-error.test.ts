import type { SessionCreated } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { loginErrorMessage, partialLoginMessage } from './login-error';

describe('mensagens de erro do login', () => {
  it.each([
    [new ApiError(401, 'invalid_credentials'), 'Matrícula ou senha incorretas.'],
    [new ApiError(429, 'too_many_attempts'), 'Muitas tentativas. Espere 15 minutos e tente de novo.'],
    [new ApiError(401, 'captcha_required'), 'O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e tente de novo.'],
    [new ApiError(502, 'unipampa_unreachable'), 'O Moodle e o GURI não responderam. Tente de novo em alguns minutos.'],
    [new ApiError(500, null), 'Algo deu errado. Tente de novo.'],
    [new TypeError('Failed to fetch'), 'Algo deu errado. Tente de novo.'],
  ])('%s', (err, message) => {
    expect(loginErrorMessage(err)).toBe(message);
  });
});

describe('partialLoginMessage', () => {
  it.each<[SessionCreated['sources'], string | null]>([
    [{ moodle: 'ok', guri: 'ok' }, null],
    [
      { moodle: 'unavailable', guri: 'ok' },
      'Entrei no GURI, mas o Moodle não respondeu. As cadeiras e tarefas do Moodle ficam paradas até você entrar de novo.',
    ],
    [
      { moodle: 'ok', guri: 'unavailable' },
      'Entrei no Moodle, mas o GURI não respondeu. Frequência, histórico e horas ficam parados até você entrar de novo.',
    ],
    [
      { moodle: 'ok', guri: 'captcha_required' },
      'Entrei no Moodle, mas o GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.',
    ],
    [
      { moodle: 'ok', guri: 'invalid_credentials' },
      'Entrei no Moodle, mas o GURI recusou a senha. Ele fica parado até você entrar de novo.',
    ],
  ])('%o', (sources, message) => {
    expect(partialLoginMessage(sources)).toBe(message);
  });
});
