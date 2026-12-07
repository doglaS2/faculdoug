// RU1.2: repositório de ru_meals (design §3 e §8 de add-ru-menu).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openNodeDb, type NodeDb } from '../../../../../apps/server/src/db-node';
import type { RuMealInput, RuMenuWeek } from '../../ru/menu-parser';
import { runMigrations } from '../migrations';
import { listRuMealsBetween, replaceRuWeek } from './ru-meals';

let db: NodeDb;
beforeEach(async () => {
  db = openNodeDb(':memory:');
  await runMigrations(db);
});
afterEach(() => {
  db.close();
});

const meal = (date: string, kind: 'lunch' | 'dinner', main: string, over: Partial<RuMealInput> = {}): RuMealInput => ({
  date,
  meal: kind,
  main,
  sides: 'Arroz e feijão',
  garnish: 'Farofa',
  vegetarian: 'Omelete',
  salad: 'Alface',
  dessert: 'Fruta',
  juice: 'Suco de uva',
  ...over,
});

describe('ru-meals repository', () => {
  it('replaceRuWeek substitui só o período da semana, preserva a semana anterior e remove refeição retirada', async () => {
    const prevWeek: RuMenuWeek = {
      from: '2026-11-30',
      to: '2026-12-05',
      meals: [meal('2026-12-02', 'lunch', 'Prato semana anterior')],
    };
    const initialCurrent: RuMenuWeek = {
      from: '2026-12-07',
      to: '2026-12-12',
      meals: [
        meal('2026-12-09', 'lunch', 'Almoço quarta'),
        meal('2026-12-09', 'dinner', 'Janta quarta que vai sair'),
      ],
    };
    await replaceRuWeek(db, prevWeek, 1000);
    await replaceRuWeek(db, initialCurrent, 2000);

    const updatedCurrent: RuMenuWeek = {
      from: '2026-12-07',
      to: '2026-12-12',
      meals: [
        meal('2026-12-09', 'lunch', 'Almoço quarta atualizado', { garnish: null }),
        meal('2026-12-10', 'dinner', 'Janta quinta nova'),
      ],
    };
    await replaceRuWeek(db, updatedCurrent, 3000);

    const all = await listRuMealsBetween(db, '2026-11-01', '2026-12-31');
    expect(all.map((r) => [r.date, r.meal, r.main, r.garnish, r.fetched_at])).toEqual([
      ['2026-12-02', 'lunch', 'Prato semana anterior', 'Farofa', 1000],
      ['2026-12-09', 'lunch', 'Almoço quarta atualizado', null, 3000],
      ['2026-12-10', 'dinner', 'Janta quinta nova', 'Farofa', 3000],
    ]);
  });

  it('listRuMealsBetween filtra o intervalo inclusivo e ordena por data e almoço antes de janta', async () => {
    const week: RuMenuWeek = {
      from: '2026-12-07',
      to: '2026-12-12',
      meals: [
        meal('2026-12-08', 'dinner', 'Terça janta'),
        meal('2026-12-07', 'dinner', 'Segunda janta'),
        meal('2026-12-07', 'lunch', 'Segunda almoço'),
        meal('2026-12-08', 'lunch', 'Terça almoço'),
        meal('2026-12-09', 'lunch', 'Quarta almoço'),
      ],
    };
    await replaceRuWeek(db, week, 5000);

    const rows = await listRuMealsBetween(db, '2026-12-07', '2026-12-08');
    expect(rows.map((r) => [r.date, r.meal, r.main])).toEqual([
      ['2026-12-07', 'lunch', 'Segunda almoço'],
      ['2026-12-07', 'dinner', 'Segunda janta'],
      ['2026-12-08', 'lunch', 'Terça almoço'],
      ['2026-12-08', 'dinner', 'Terça janta'],
    ]);
  });

  it('replaceRuWeek roda em transação: falha na inserção reverte o DELETE da semana', async () => {
    await replaceRuWeek(
      db,
      { from: '2026-12-07', to: '2026-12-12', meals: [meal('2026-12-07', 'lunch', 'Preservado')] },
      100,
    );
    const broken = {
      from: '2026-12-07',
      to: '2026-12-12',
      meals: [{ ...meal('2026-12-07', 'lunch', 'Inválido'), meal: 'snack' as 'lunch' }],
    };
    await expect(replaceRuWeek(db, broken, 200)).rejects.toThrow();
    const rows = await listRuMealsBetween(db, '2026-12-07', '2026-12-12');
    expect(rows.map((r) => [r.date, r.meal, r.main, r.fetched_at])).toEqual([['2026-12-07', 'lunch', 'Preservado', 100]]);
  });
});
