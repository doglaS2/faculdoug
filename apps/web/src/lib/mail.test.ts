import { describe, expect, it } from 'vitest';
import { categoryBadge, courseChips, formatSize, mailFullDate, mailShortDate, moveRule, parseRecipients, ruleIsValid, rulesWithSender, type RuleDraft } from './mail';

describe('datas da lista e da leitura', () => {
  const now = new Date('2026-10-15T15:00:00-03:00');
  it('hoje HH:mm, este ano dd/mm, senão dd/mm/aa, no fuso de São Paulo', () => {
    expect(mailShortDate('2026-10-15T09:05:00-03:00', now)).toBe('09:05');
    // 01:30 UTC do dia 15 ainda é dia 14 em São Paulo
    expect(mailShortDate('2026-10-15T01:30:00Z', now)).toBe('14/10');
    expect(mailShortDate('2025-12-31T10:00:00-03:00', now)).toBe('31/12/25');
  });
  it('data completa dd/mm/aaaa HH:mm', () => {
    expect(mailFullDate('2026-10-15T12:34:00Z')).toBe('15/10/2026 09:34');
  });
});

describe('selo e subfiltro de cadeira', () => {
  it('Professores leva o nome da cadeira; as outras, o rótulo da categoria', () => {
    expect(categoryBadge({ category: 'professores', courseName: 'Estruturas de Dados II' })).toBe('Estruturas de Dados II');
    expect(categoryBadge({ category: 'professores', courseName: null })).toBe('Professores');
    expect(categoryBadge({ category: 'secretaria', courseName: null })).toBe('Secretaria/Institucional');
  });

  it('cadeiras com e-mail por nome, com contagem, e "Sem cadeira" no fim só quando há', () => {
    expect(
      courseChips([
        { courseId: 103, courseName: 'Engenharia de Software I' },
        { courseId: 101, courseName: 'Estruturas de Dados II' },
        { courseId: 101, courseName: 'Estruturas de Dados II' },
        { courseId: null, courseName: null },
      ]),
    ).toEqual([
      { courseId: 103, label: 'Engenharia de Software I', count: 1 },
      { courseId: 101, label: 'Estruturas de Dados II', count: 2 },
      { courseId: null, label: 'Sem cadeira', count: 1 },
    ]);
    expect(courseChips([{ courseId: 101, courseName: 'ED II' }])).toEqual([{ courseId: 101, label: 'ED II', count: 1 }]);
  });
});

describe('regras', () => {
  const seed: RuleDraft[] = [
    { field: 'from_contains', pattern: 'moodle', category: 'outros', courseId: null },
    { field: 'from_email', pattern: 'Bruno.Exemplo@unipampa.edu.br', category: 'outros', courseId: null },
  ];

  it('Classificar remetente devolve só os campos do PUT (sem id e position das regras salvas)', () => {
    const saved = [{ id: 9, position: 1, field: 'from_contains' as const, pattern: 'moodle', category: 'outros' as const, courseId: null }];
    expect(rulesWithSender(saved, 'x@y.br', 'outros', null)[1]).toEqual({ field: 'from_contains', pattern: 'moodle', category: 'outros', courseId: null });
  });

  it('Classificar remetente põe a regra from_email no topo e tira a antiga do mesmo endereço', () => {
    expect(rulesWithSender(seed, 'bruno.exemplo@unipampa.edu.br', 'professores', 103)).toEqual([
      { field: 'from_email', pattern: 'bruno.exemplo@unipampa.edu.br', category: 'professores', courseId: 103 },
      seed[0],
    ]);
    // cadeira só vale em Professores
    expect(rulesWithSender([], 'x@y.br', 'secretaria', 103)[0]).toMatchObject({ category: 'secretaria', courseId: null });
  });

  it('subir e descer sem sair dos limites', () => {
    expect(moveRule(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveRule(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    const same = ['a', 'b'];
    expect(moveRule(same, 0, -1)).toBe(same);
    expect(moveRule(same, 1, 1)).toBe(same);
  });

  it('padrão obrigatório, exceto na regra da cadeira', () => {
    expect(ruleIsValid({ field: 'from_contains', pattern: ' ', category: 'outros', courseId: null })).toBe(false);
    expect(ruleIsValid({ field: 'from_contains', pattern: '@', category: 'outros', courseId: null })).toBe(false);
    expect(ruleIsValid({ field: 'subject_contains', pattern: 'Prova', category: 'outros', courseId: null })).toBe(true);
    expect(ruleIsValid({ field: 'subject_mentions_course', pattern: '', category: 'professores', courseId: null })).toBe(true);
  });
});

describe('formatSize', () => {
  it('B, KB e MB', () => {
    expect(formatSize(900)).toBe('900 B');
    expect(formatSize(48213)).toBe('47 KB');
    expect(formatSize(1258291)).toBe('1,2 MB');
  });
});

describe('parseRecipients', () => {
  it('vírgula ou ponto e vírgula; o primeiro inválido vai para a mensagem', () => {
    expect(parseRecipients('a@x.br, b@y.org; c@z.com.br')).toEqual({ emails: ['a@x.br', 'b@y.org', 'c@z.com.br'], invalid: null });
    expect(parseRecipients('a@x.br, fulano@')).toEqual({ emails: ['a@x.br', 'fulano@'], invalid: 'fulano@' });
    expect(parseRecipients('<a@x.br>').invalid).toBe('<a@x.br>');
    expect(parseRecipients('"a"@x.br').invalid).toBe('"a"@x.br');
    expect(parseRecipients('  ;, ')).toEqual({ emails: [], invalid: null });
  });
});
