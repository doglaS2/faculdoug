import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { loginErrorMessage } from './login-error';

describe('mensagens de erro do login (design.md §8.5)', () => {
  it.each([
    [new ApiError(401, 'invalid_credentials'), 'Matrícula ou senha incorretas.'],
    [new ApiError(502, 'moodle_unreachable'), 'Não consegui falar com o Moodle. Verifique sua internet.'],
    [new ApiError(502, 'moodle_unexpected'), 'O Moodle respondeu de um jeito inesperado. Tente de novo em alguns minutos.'],
    [new ApiError(500, null), 'Algo deu errado. Tente de novo.'],
    [new TypeError('Failed to fetch'), 'Algo deu errado. Tente de novo.'],
  ])('%s', (err, message) => {
    expect(loginErrorMessage(err)).toBe(message);
  });
});
