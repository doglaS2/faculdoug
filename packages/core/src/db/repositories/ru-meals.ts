import type { RuMealKind, RuMenuWeek } from '../../ru/menu-parser';
import type { DbAdapter, DbTx } from '../adapter';

export interface RuMealRow {
  date: string;
  meal: RuMealKind;
  main: string | null;
  sides: string | null;
  garnish: string | null;
  vegetarian: string | null;
  salad: string | null;
  dessert: string | null;
  juice: string | null;
  fetched_at: number;
}

/**
 * Substitui as refeições do período `[week.from, week.to]` numa transação (design §3 de add-ru-menu),
 * preservando semanas fora desse intervalo e removendo refeições retiradas da semana publicada.
 */
export async function replaceRuWeek(db: Pick<DbAdapter, 'transaction'>, week: RuMenuWeek, fetchedAt: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM ru_meals WHERE date BETWEEN ? AND ?', [week.from, week.to]);
    for (const m of week.meals) {
      await tx.run(
        `INSERT INTO ru_meals (date, meal, main, sides, garnish, vegetarian, salad, dessert, juice, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(date, meal) DO UPDATE SET main = excluded.main, sides = excluded.sides,
           garnish = excluded.garnish, vegetarian = excluded.vegetarian, salad = excluded.salad,
           dessert = excluded.dessert, juice = excluded.juice, fetched_at = excluded.fetched_at`,
        [m.date, m.meal, m.main, m.sides, m.garnish, m.vegetarian, m.salad, m.dessert, m.juice, fetchedAt],
      );
    }
  });
}

/** Refeições guardadas em `[fromDate, toDate]`, ordenadas por data e almoço antes de janta (design §3). */
export function listRuMealsBetween(db: Pick<DbTx, 'all'>, fromDate: string, toDate: string): Promise<RuMealRow[]> {
  return db.all<RuMealRow>(
    `SELECT date, meal, main, sides, garnish, vegetarian, salad, dessert, juice, fetched_at
     FROM ru_meals
     WHERE date BETWEEN ? AND ?
     ORDER BY date, CASE meal WHEN 'lunch' THEN 0 ELSE 1 END`,
    [fromDate, toDate],
  );
}
