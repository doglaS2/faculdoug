import { ApiError } from './api';

/** Mensagens de erro exatas do login por código de resposta (design.md §8.5). */
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Matrícula ou senha incorretas.';
    if (err.status === 502 && err.code === 'moodle_unreachable') return 'Não consegui falar com o Moodle. Verifique sua internet.';
    if (err.status === 502 && err.code === 'moodle_unexpected') {
      return 'O Moodle respondeu de um jeito inesperado. Tente de novo em alguns minutos.';
    }
  }
  return 'Algo deu errado. Tente de novo.';
}
