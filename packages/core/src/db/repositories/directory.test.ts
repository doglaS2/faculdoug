// Repositório do diretório de docentes (design §6.1 e §10 de add-class-schedule). Só nomes fictícios.
import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../../apps/server/src/db-node';
import type { GuriAcademicAttempt } from '../../guri/types';
import { runMigrations } from '../migrations';
import { replaceAcademicAttempts } from './academic';
import { deleteDirectoryEmails, directoryCandidates, listDirectoryEmails, teacherNames, upsertDirectoryEmail } from './directory';

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});

const NOW = 1_800_000_000;
const DAY = 86_400;

const att = (code: string, situation: string, teachers: string[]): GuriAcademicAttempt => ({
  code,
  name: `CADEIRA ${code}`,
  situation,
  termYear: 2026,
  termPeriod: 2,
  credits: 4,
  ch: 60,
  grade: null,
  teachers,
});

const seed = () =>
  replaceAcademicAttempts(db, [
    att('X1', 'Aprovado com nota', ['DOCENTE FICTÍCIO ANTIGO']),
    att('X2', 'Matrícula', ['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS']),
    att('X3', 'Matrícula', ['Docente Ficticia Dois', 'DOCENTE FICTÍCIO UM']),
  ], NOW);

describe('teacherNames', () => {
  it('só considera Matrícula, na ordem, sem repetidos pela chave normalizada e com a primeira grafia', async () => {
    await seed();
    expect(await teacherNames(db)).toEqual(['DOCENTE FICTÍCIA DOIS', 'DOCENTE FICTÍCIO TRÊS', 'DOCENTE FICTÍCIO UM']);
  });
});

describe('directoryCandidates', () => {
  it('pula quem foi consultado há menos de 30 dias e respeita o limite', async () => {
    await seed();
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIA DOIS', status: 'found', email: 'docente.ficticia.dois@unipampa.edu.br', fetchedAt: NOW - 29 * DAY });
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIO TRES', status: 'ambiguous', email: null, fetchedAt: NOW - 31 * DAY });
    expect(await directoryCandidates(db, NOW, 30)).toEqual(['DOCENTE FICTÍCIO TRÊS', 'DOCENTE FICTÍCIO UM']);
    expect(await directoryCandidates(db, NOW, 1)).toEqual(['DOCENTE FICTÍCIO TRÊS']);
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIO TRES', status: 'ambiguous', email: null, fetchedAt: NOW - 30 * DAY });
    expect(await directoryCandidates(db, NOW, 30)).toEqual(['DOCENTE FICTÍCIO UM']);
  });
});

describe('upsertDirectoryEmail', () => {
  it('atualiza a linha existente e deleteDirectoryEmails apaga tudo', async () => {
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIO UM', status: 'not_found', email: null, fetchedAt: NOW - DAY });
    await upsertDirectoryEmail(db, { nameKey: 'DOCENTE FICTICIO UM', status: 'found', email: 'docente.ficticio.um@unipampa.edu.br', fetchedAt: NOW });
    expect(await listDirectoryEmails(db)).toEqual([
      { name_key: 'DOCENTE FICTICIO UM', status: 'found', email: 'docente.ficticio.um@unipampa.edu.br', fetched_at: NOW },
    ]);
    await deleteDirectoryEmails(db);
    expect(await listDirectoryEmails(db)).toEqual([]);
  });
});
