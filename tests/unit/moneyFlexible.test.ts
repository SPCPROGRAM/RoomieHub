import { describe, expect, it } from 'vitest';
import { balanceSummary, budgetStatus, computeBalances, expenseExportRows, occurrenceOn, parsePercentInput, splitProblem, spentByCategory, splitWeighted, toCsv, upcomingOccurrences } from '@/domain/money';

const people = (n: number) => Array.from({ length: n }, (_, i) => `u${String(i).padStart(2, '0')}`);
const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);

describe('flexible splits (v0.7, same rules as SQL)', () => {
  it('exact, percent and parts add up to the total; leftovers go to the largest remainders', () => {
    expect(splitWeighted(100, 'exact', [{ userId: 'a', weight: 70 }, { userId: 'b', weight: 30 }]).map((s) => s.amount)).toEqual([70, 30]);
    expect(splitWeighted(100, 'percent', [{ userId: 'a', weight: 3334 }, { userId: 'b', weight: 3333 }, { userId: 'c', weight: 3333 }]).map((s) => s.amount)).toEqual([34, 33, 33]);
    expect(splitWeighted(100001, 'shares', [{ userId: 'a', weight: 2 }, { userId: 'b', weight: 1 }, { userId: 'c', weight: 1 }]).map((s) => s.amount)).toEqual([50001, 25000, 25000]);
    // ties keep the given order
    expect(splitWeighted(2, 'shares', [{ userId: 'a', weight: 1 }, { userId: 'b', weight: 1 }, { userId: 'c', weight: 1 }]).map((s) => s.amount)).toEqual([1, 1, 0]);
  });

  it('small amounts and 20 people never lose or invent a peso', () => {
    for (const amount of [1, 7, 19, 20, 21, 999_999, 1_000_000_000_000]) {
      const entries = people(20).map((userId, i) => ({ userId, weight: (i % 3) + 1 }));
      expect(sum(splitWeighted(amount, 'shares', entries))).toBe(amount);
      expect(sum(splitWeighted(amount, 'percent', people(20).map((userId) => ({ userId, weight: 500 }))))).toBe(amount);
      expect(sum(splitWeighted(amount, 'equal', entries))).toBe(amount);
    }
  });

  it('explains what is wrong instead of saving a bad split', () => {
    expect(splitProblem(100, 'exact', [{ userId: 'a', weight: 60 }, { userId: 'b', weight: 30 }])).toBe('split_sum_mismatch');
    expect(splitProblem(100, 'percent', [{ userId: 'a', weight: 5000 }])).toBe('split_sum_mismatch');
    expect(splitProblem(100, 'shares', [{ userId: 'a', weight: 0 }])).toBe('invalid_split');
    expect(splitProblem(100, 'shares', [{ userId: 'a', weight: 1001 }])).toBe('invalid_split');
    expect(splitProblem(100, 'equal', [])).toBe('participants_required');
    expect(splitProblem(100, 'equal', [{ userId: 'a', weight: 1 }, { userId: 'a', weight: 1 }])).toBe('participants_duplicated');
    expect(() => splitWeighted(100, 'exact', [{ userId: 'a', weight: 1 }])).toThrow('split_sum_mismatch');
    expect(parsePercentInput('33,33')).toBe(3333);
    expect(parsePercentInput('50 %')).toBe(5000);
    expect(parsePercentInput('100.001')).toBeNull();
    expect(parsePercentInput('0')).toBeNull();
  });
});

describe('payments, recurring, budgets, export (v0.7)', () => {
  it('only confirmed payments move balances', () => {
    const b = computeBalances(['a', 'b'], [{ id: 'e', paid_by: 'a', amount: 100 }], [{ expense_id: 'e', user_id: 'a', amount: 50 }, { expense_id: 'e', user_id: 'b', amount: 50 }], [
      { from_user: 'b', to_user: 'a', amount: 50, status: 'pending' },
      { from_user: 'b', to_user: 'a', amount: 50, status: 'rejected' },
    ]);
    expect(b.get('b')).toBe(-50);
    expect(computeBalances(['a', 'b'], [], [], [{ from_user: 'b', to_user: 'a', amount: 10 }]).get('b')).toBe(10); // older rows count
    expect(balanceSummary(-50)).toEqual({ owe: 50, owed: 0 });
  });

  it('recurring dates do not drift at month ends; paused shows nothing', () => {
    expect(occurrenceOn('2026-01-31', 'monthly', 1)).toBe('2026-02-28');
    expect(occurrenceOn('2026-01-31', 'monthly', 2)).toBe('2026-03-31');
    expect(occurrenceOn('2026-12-20', 'weekly', 2)).toBe('2027-01-03');
    expect(upcomingOccurrences({ anchor_on: '2026-01-31', frequency: 'monthly', cycles: 1, paused: false }, 2)).toEqual(['2026-02-28', '2026-03-31']);
    expect(upcomingOccurrences({ anchor_on: '2026-01-31', frequency: 'monthly', cycles: 1, paused: true })).toEqual([]);
  });

  it('budgets warn softly from 80 %, CSV is safe for Excel', () => {
    expect(budgetStatus(79, 100).level).toBe('ok');
    expect(budgetStatus(80, 100).level).toBe('near');
    expect(budgetStatus(101, 100).level).toBe('over');
    expect(toCsv([['Fecha', 'Descripción'], ['2026-12-01', 'Pan; "integral"']], ';')).toBe('\uFEFFFecha;Descripción\r\n2026-12-01;"Pan; ""integral"""\r\n');
  });
});

describe('budgets and month export', () => {
  it('adds up spending per category, ignoring expenses without one', () => {
    const m = spentByCategory([
      { category_id: 'c1', amount: 100 },
      { category_id: 'c1', amount: 50 },
      { category_id: null, amount: 999 },
      { category_id: 'c2', amount: 7 },
    ]);
    expect([...m]).toEqual([
      ['c1', 150],
      ['c2', 7],
    ]);
  });

  it('exports one line per person who owes, oldest first, saying who paid', () => {
    const rows = expenseExportRows(
      [
        { id: 'e2', spent_on: '2026-12-10', description: 'Luz', category_id: null, paid_by: 'a', amount: 90 },
        { id: 'e1', spent_on: '2026-12-01', description: 'Mercado', category_id: 'c', paid_by: 'b', amount: 30 },
      ],
      [
        { expense_id: 'e1', user_id: 'a', amount: 20 },
        { expense_id: 'e1', user_id: 'b', amount: 10 },
        { expense_id: 'e2', user_id: 'b', amount: 90 },
      ],
      { header: ['date', 'what', 'cat', 'paid', 'total', 'owes', 'amount'], nameOf: (id) => id.toUpperCase(), categoryOf: (c) => (c ? 'Comida' : '') },
    );
    expect(rows).toEqual([
      ['date', 'what', 'cat', 'paid', 'total', 'owes', 'amount'],
      ['2026-12-01', 'Mercado', 'Comida', 'B', 30, 'A', 20],
      ['2026-12-01', 'Mercado', 'Comida', 'B', 30, 'B', 10],
      ['2026-12-10', 'Luz', '', 'A', 90, 'B', 90],
    ]);
    expect(toCsv(rows, ';')).toContain('2026-12-10;Luz;;A;90;B;90');
  });
});
