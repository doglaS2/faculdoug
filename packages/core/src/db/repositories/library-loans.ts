// Retrato dos empréstimos do Meu Pergamum (design §16.3 da change add-push-notifications).
import type { DbTx } from '../adapter';
import type { PergamumLoan } from '../../pergamum/account';

type Exec = Pick<DbTx, 'all' | 'run'>;

interface LibraryLoanRow {
  cod_exemplar: string;
  cod_biblioteca_exemplar: string;
  title: string;
  kind: string;
  library: string;
  due_date: string;
  renewals: number;
  renewals_allowed: number;
  reserved: number;
}

/** Substitui o retrato (o chamador abre a transação). */
export async function replaceLibraryLoans(db: Exec, loans: readonly PergamumLoan[]): Promise<void> {
  await db.run('DELETE FROM library_loans');
  for (const l of loans) {
    await db.run(
      `INSERT INTO library_loans (cod_exemplar, cod_biblioteca_exemplar, title, kind, library, due_date, renewals, renewals_allowed, reserved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (cod_exemplar, cod_biblioteca_exemplar) DO NOTHING`,
      [
        l.codExemplar,
        l.codBibliotecaExemplar,
        l.title,
        l.kind,
        l.library,
        l.dueDate,
        l.renewals,
        l.renewalsAllowed,
        l.reserved ? 1 : 0,
      ],
    );
  }
}

export async function listLibraryLoans(db: Pick<DbTx, 'all'>): Promise<PergamumLoan[]> {
  const rows = await db.all<LibraryLoanRow>(
    'SELECT * FROM library_loans ORDER BY due_date, cod_exemplar, cod_biblioteca_exemplar',
  );
  return rows.map((r) => ({
    codExemplar: r.cod_exemplar,
    codBibliotecaExemplar: r.cod_biblioteca_exemplar,
    title: r.title,
    kind: r.kind,
    library: r.library,
    dueDate: r.due_date,
    renewals: r.renewals,
    renewalsAllowed: r.renewals_allowed,
    reserved: r.reserved === 1,
  }));
}

/** A regra do catálogo: sem reserva, não vencido (`today` = `AAAA-MM-DD` local) e com renovações sobrando. */
export function isRenewable(loan: PergamumLoan, today: string): boolean {
  return !loan.reserved && loan.dueDate >= today && loan.renewals < loan.renewalsAllowed;
}
