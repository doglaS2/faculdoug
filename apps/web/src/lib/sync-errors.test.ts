import { describe, expect, it } from 'vitest';
import { GURI_UNAVAILABLE_DETAIL, syncErrorText } from './sync-errors';

const CODES = [
  'guri_unavailable',
  'network',
  'login_unexpected',
  'session_expired',
  'invalid_credentials',
  'captcha_required',
  'reconnect_required',
  'internal',
  'parse_diario',
  'parse_meus_horarios_grade',
  'parse_google_email',
  'ajax_servicenotavailable',
  'google_rate_limited',
  'api_disabled:chat',
  'scope_missing:email',
  'codigo_que_nao_existe',
  null,
];

describe('syncErrorText', () => {
  it('GURI fora do ar é aviso, com a frase de madrugada e fins de semana', () => {
    expect(syncErrorText('guri_unavailable', 'guri')).toEqual({
      tone: 'warning',
      title: 'GURI fora do ar',
      detail: GURI_UNAVAILABLE_DETAIL,
      short: 'Fora do ar',
    });
  });

  it('parse_diario vira frase humana de erro, com o nome da fonte', () => {
    expect(syncErrorText('parse_diario', 'guri')).toMatchObject({
      tone: 'error',
      title: 'Erro ao sincronizar',
      detail: 'Não conseguimos ler uma página do GURI. Os dados anteriores continuam valendo.',
      short: 'Com erro',
    });
  });

  it('sessão expirada pede para entrar de novo', () => {
    const t = syncErrorText('session_expired', 'moodle');
    expect(t.short).toBe('Sessão expirada');
    expect(t.detail).toBe('A sessão do Moodle expirou. Entre de novo para voltar a sincronizar.');
  });

  it('código desconhecido e nulo viram texto genérico', () => {
    expect(syncErrorText('codigo_que_nao_existe', 'moodle').detail).toBe('Algo deu errado ao sincronizar o Moodle. Tentamos de novo sozinhos.');
    expect(syncErrorText(null, 'guri').detail).toBe('Algo deu errado ao sincronizar o GURI. Tentamos de novo sozinhos.');
  });

  it('nenhum texto mostra o código interno', () => {
    for (const code of CODES) {
      for (const source of ['moodle', 'guri', 'google'] as const) {
        const t = syncErrorText(code, source);
        for (const s of [t.title, t.detail, t.short]) {
          expect(s).not.toMatch(/_|:/);
          if (code) expect(s).not.toContain(code);
        }
      }
    }
  });
});
