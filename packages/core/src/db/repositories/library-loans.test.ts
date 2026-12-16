import { beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../../apps/server/src/db-node';
import type { PergamumLoan } from '../../pergamum/account';
import { runMigrations } from '../migrations';
import { isRenewable, listLibraryLoans, replaceLibraryLoans } from './library-loans';

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});

const loan = (cod: string, over: Partial<PergamumLoan> = {}): PergamumLoan => ({
  codExemplar: cod,
  codBibliotecaExemplar: '7',
  title: `Livro Fictício ${cod}`,
  kind: 'Livros',
  library: 'Biblioteca Fictícia',
  dueDate: '2026-12-17',
  renewals: 0,
  renewalsAllowed: 10,
  reserved: false,
  ...over,
});

describe('library_loans', () => {
  it('substitui o retrato inteiro, ordenado por devolução', async () => {
    await replaceLibraryLoans(db, [loan('1'), loan('2')]);
    await replaceLibraryLoans(db, [
      loan('3', { dueDate: '2026-12-26' }),
      loan('4'),
      loan('5', { reserved: true }),
    ]);
    const rows = await listLibraryLoans(db);
    expect(rows.map((l) => l.codExemplar)).toEqual(['4', '5', '3']);
    expect(rows[1]).toEqual(loan('5', { reserved: true }));
  });

  it('renovável: sem reserva, não vencido e com renovações sobrando', () => {
    const today = '2026-12-16';
    expect(isRenewable(loan('1'), today)).toBe(true);
    expect(isRenewable(loan('1', { dueDate: today }), today)).toBe(true);
    expect(isRenewable(loan('1', { dueDate: '2026-12-15' }), today)).toBe(false);
    expect(isRenewable(loan('1', { reserved: true }), today)).toBe(false);
    expect(isRenewable(loan('1', { renewals: 10 }), today)).toBe(false);
  });
});
