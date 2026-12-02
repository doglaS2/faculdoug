// G2.1: classificação do e-mail por regras ordenadas (design §7.3 da change add-google-workspace-integration).
import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../apps/server/src/db-node';
import { runMigrations } from '../db/migrations';
import { setMeta } from '../db/repositories/meta';
import { listMailRules, replaceMailRules, type MailRuleInput } from '../db/repositories/mail-rules';
import { classifyMail, courseLabels, reclassifyAllMail, type ClassifyCourse, type ClassifyRule } from './classify';

const ED2: ClassifyCourse = { id: 101, shortname: '447001-ESTRUTURAS DE DADOS II', fullname: '447001-ESTRUTURAS DE DADOS II' };
const CN: ClassifyCourse = { id: 102, shortname: '447002-CALCULO NUMERICO', fullname: '447002-CALCULO NUMERICO' };
const ES1: ClassifyCourse = { id: 103, shortname: '447003-ENGENHARIA DE SOFTWARE I', fullname: '447003-ENGENHARIA DE SOFTWARE I' };
const RP: ClassifyCourse = { id: 104, shortname: 'RP VI 2026.2', fullname: 'RP VI 2026.2' };
const COURSES = [ED2, CN, ES1, RP];

/** Regras-semente de design §6.2, na ordem. */
const SEED: ClassifyRule[] = [
  { field: 'from_contains', pattern: 'moodle', category: 'outros', course_id: null },
  { field: 'subject_mentions_course', pattern: '', category: 'professores', course_id: null },
  { field: 'from_contains', pattern: 'coord', category: 'coordenacao', course_id: null },
  { field: 'from_contains', pattern: 'direcao', category: 'coordenacao', course_id: null },
  { field: 'from_contains', pattern: 'diretor', category: 'coordenacao', course_id: null },
  { field: 'from_contains', pattern: 'secretaria', category: 'secretaria', course_id: null },
  { field: 'from_contains', pattern: 'prograd', category: 'secretaria', course_id: null },
];

const mail = (from_name: string, from_email: string, subject: string) => ({ from_name, from_email, subject });

describe('courseLabels', () => {
  it('código de 4+ dígitos seguido de "-": os dígitos e o resto, do shortname e do fullname, normalizados', () => {
    expect(courseLabels(ED2)).toEqual(['447001', 'ESTRUTURAS DE DADOS II']);
    expect(courseLabels({ id: 1, shortname: '4470-Álgebra', fullname: 'Álgebra Linear' })).toEqual(['4470', 'ALGEBRA', 'ALGEBRA LINEAR']);
  });

  it('sem código no começo: o texto inteiro; menos de 4 dígitos não vira rótulo de código', () => {
    expect(courseLabels(RP)).toEqual(['RP VI 2026 2']);
    // texto inteiro, normalizado por normalizeName (que tira o prefixo "123-"): não há rótulo "123"
    expect(courseLabels({ id: 2, shortname: '123-Foo', fullname: '123-Foo' })).toEqual(['FOO']);
  });
});

describe('classifyMail', () => {
  it('os 9 casos do mock (design §9) com as regras-semente', () => {
    const cases: [ReturnType<typeof mail>, string, number | null][] = [
      [mail('Prof. Ana Exemplo', 'ana.exemplo@unipampa.edu.br', '[447001] Lista 3 de Estruturas de Dados II'), 'professores', 101],
      [mail('Coordenação de Engenharia de Software', 'coord.es@unipampa.edu.br', 'Ajuste de matrícula'), 'coordenacao', null],
      [mail('Secretaria Acadêmica', 'secretaria.alegrete@unipampa.edu.br', 'Documentos pendentes'), 'secretaria', null],
      [mail('Moodle Unipampa', 'noreply@moodle.unipampa.edu.br', 'CALCULO NUMERICO: novo aviso'), 'outros', null],
      [mail('Colega Fictício', 'colega@unipampa.edu.br', 'Grupo do trabalho'), 'outros', null],
      [mail('Boletim', 'boletim@exemplo.org', 'Novidades'), 'outros', null],
      [mail('Direção do Campus', 'direcao.alegrete@unipampa.edu.br', 'Calendário acadêmico'), 'coordenacao', null],
      [mail('Prof. Bruno Exemplo', 'bruno.exemplo@unipampa.edu.br', 'Dúvida sobre a prova'), 'outros', null],
      [mail('Prof. Carla Exemplo', 'carla.exemplo@unipampa.edu.br', 'Trabalho final de Engenharia de Software I'), 'professores', 103],
    ];
    for (const [m, category, course_id] of cases) expect(classifyMail(m, SEED, COURSES), m.subject).toEqual({ category, course_id });
  });

  it('from_email compara o endereço inteiro, sem diferença de maiúscula', () => {
    const rules: ClassifyRule[] = [{ field: 'from_email', pattern: 'Bruno.Exemplo@unipampa.edu.br', category: 'professores', course_id: 103 }];
    expect(classifyMail(mail('Prof. Bruno', 'bruno.exemplo@unipampa.edu.br', 'x'), rules, COURSES)).toEqual({ category: 'professores', course_id: 103 });
    expect(classifyMail(mail('Prof. Bruno', 'bruno.exemplo@unipampa.edu', 'x'), rules, COURSES)).toEqual({ category: 'outros', course_id: null });
  });

  it('from_contains procura no nome e no e-mail, sem acento', () => {
    const rules: ClassifyRule[] = [{ field: 'from_contains', pattern: 'Diretoría', category: 'coordenacao', course_id: null }];
    expect(classifyMail(mail('Diretoria do Campus', 'x@y.br', 's'), rules, [])).toEqual({ category: 'coordenacao', course_id: null });
    expect(classifyMail(mail('Fulano', 'diretoria@y.br', 's'), rules, [])).toEqual({ category: 'coordenacao', course_id: null });
    expect(classifyMail(mail('Fulano', 'x@y.br', 'diretoria'), rules, [])).toEqual({ category: 'outros', course_id: null });
  });

  it('subject_contains procura só no assunto e impõe o course_id da regra', () => {
    const rules: ClassifyRule[] = [{ field: 'subject_contains', pattern: 'PROVA', category: 'professores', course_id: 102 }];
    expect(classifyMail(mail('Diretoria', 'x@y.br', 'Sobre a próva de amanhã'), rules, COURSES)).toEqual({ category: 'professores', course_id: 102 });
    expect(classifyMail(mail('prova', 'prova@y.br', 'outro assunto'), rules, COURSES)).toEqual({ category: 'outros', course_id: null });
  });

  it('a ordem decide: a primeira regra que casa vence', () => {
    const a: ClassifyRule = { field: 'from_contains', pattern: 'ana', category: 'secretaria', course_id: null };
    const b: ClassifyRule = { field: 'subject_contains', pattern: 'lista', category: 'professores', course_id: null };
    const m = mail('Ana', 'ana@y.br', 'Lista 1');
    expect(classifyMail(m, [a, b], [])).toEqual({ category: 'secretaria', course_id: null });
    expect(classifyMail(m, [b, a], [])).toEqual({ category: 'professores', course_id: null });
  });

  it('subject_mentions_course: o rótulo do fullname também casa, e a cadeira casada vira course_id mesmo com course_id na regra', () => {
    const c: ClassifyCourse = { id: 7, shortname: 'ES-2', fullname: '4471-Projeto de Software' };
    const rule: ClassifyRule = { field: 'subject_mentions_course', pattern: '', category: 'professores', course_id: 999 };
    expect(classifyMail(mail('x', 'x@y.br', 'Entrega de PROJETO DE SOFTWARE'), [rule], [c])).toEqual({ category: 'professores', course_id: 7 });
  });

  it('subject_mentions_course: mais de uma cadeira casa, vence o rótulo mais longo', () => {
    const curta: ClassifyCourse = { id: 1, shortname: 'Engenharia', fullname: 'Engenharia' };
    const rule: ClassifyRule = { field: 'subject_mentions_course', pattern: '', category: 'professores', course_id: null };
    expect(classifyMail(mail('x', 'x@y.br', 'Prova de Engenharia de Software I'), [rule], [curta, ES1])).toEqual({ category: 'professores', course_id: 103 });
    expect(classifyMail(mail('x', 'x@y.br', 'Prova de Engenharia de Software I'), [rule], [ES1, curta])).toEqual({ category: 'professores', course_id: 103 });
  });

  it('subject_mentions_course: rótulo com menos de 6 caracteres é ignorado', () => {
    const c: ClassifyCourse = { id: 9, shortname: '44701-Redes', fullname: '44701-Redes' };
    const rule: ClassifyRule = { field: 'subject_mentions_course', pattern: '', category: 'professores', course_id: null };
    expect(courseLabels(c)).toEqual(['44701', 'REDES']);
    expect(classifyMail(mail('x', 'x@y.br', 'Aula de Redes 44701'), [rule], [c])).toEqual({ category: 'outros', course_id: null });
  });

  it('nenhuma regra casou: outros, sem cadeira', () => {
    expect(classifyMail(mail('x', 'x@y.br', 'qualquer'), [], COURSES)).toEqual({ category: 'outros', course_id: null });
  });
});

describe('reclassifyAllMail e as regras guardadas', () => {
  let db: NodeDb;
  const NOW = Math.floor(Date.UTC(2026, 9, 1) / 1000);

  beforeEach(async () => {
    db = openNodeDb(':memory:');
    await runMigrations(db);
    await setMeta(db, 'current_term', '2026-2');
    await setMeta(db, 'current_term_source', 'guri');
    for (const c of [...COURSES, { id: 203, shortname: '445101-ESTRUTURAS DE DADOS I', fullname: '445101-ESTRUTURAS DE DADOS I' }]) {
      const term = c.id === 203 ? [2025, 2] : [2026, 2];
      await db.run('INSERT INTO courses (id, shortname, fullname, term_year, term_period, view_url, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1)', [c.id, c.shortname, c.fullname, term[0], term[1], 'https://exemplo.org']);
    }
  });

  const insertMail = (id: string, from_name: string, from_email: string, subject: string) =>
    db.run(
      `INSERT INTO mail_messages (id, thread_id, from_name, from_email, to_json, cc_json, subject, snippet, internal_date, unread, category, course_id, first_seen_at)
       VALUES (?, ?, ?, ?, '[]', '[]', ?, '', 1, 0, 'outros', NULL, 1)`,
      [id, id, from_name, from_email, subject],
    );

  it('M7 traz as 7 regras-semente na ordem de design §6.2', async () => {
    const rules = await listMailRules(db);
    expect(rules.map((r) => [r.position, r.field, r.pattern, r.category, r.course_id])).toEqual(SEED.map((r, i) => [i + 1, r.field, r.pattern, r.category, null]));
  });

  it('reclassifica todas as linhas com as regras do banco e só as cadeiras do termo atual', async () => {
    await insertMail('a', 'Prof. Ana Exemplo', 'ana.exemplo@unipampa.edu.br', '[447001] Lista 3');
    await insertMail('b', 'Fulano', 'fulano@exemplo.org', 'Revisão de Estruturas de Dados I');
    await insertMail('c', 'Coordenação', 'coord@unipampa.edu.br', 'Aviso');
    await reclassifyAllMail(db, NOW);
    const rows = await db.all<{ id: string; category: string; course_id: number | null }>('SELECT id, category, course_id FROM mail_messages ORDER BY id');
    expect(rows).toEqual([
      { id: 'a', category: 'professores', course_id: 101 },
      // "ESTRUTURAS DE DADOS I" é do termo antigo; "ESTRUTURAS DE DADOS II" não está no assunto
      { id: 'b', category: 'outros', course_id: null },
      { id: 'c', category: 'coordenacao', course_id: null },
    ]);
  });

  it('replaceMailRules grava as posições pelo índice e a reclassificação segue a lista nova', async () => {
    await insertMail('a', 'Prof. Bruno Exemplo', 'bruno.exemplo@unipampa.edu.br', 'Dúvida sobre a prova');
    const rules: MailRuleInput[] = [
      { field: 'from_email', pattern: 'bruno.exemplo@unipampa.edu.br', category: 'professores', course_id: 103 },
      ...SEED,
    ];
    await db.transaction((tx) => replaceMailRules(tx, rules));
    expect((await listMailRules(db)).map((r) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    await reclassifyAllMail(db, NOW);
    expect(await db.get('SELECT category, course_id FROM mail_messages')).toEqual({ category: 'professores', course_id: 103 });
  });
});
