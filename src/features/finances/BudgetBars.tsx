import { useTranslation } from 'react-i18next';
import { ProgressBar } from '@/components/ui/Feedback';
import { budgetStatus, spentByCategory } from '@/domain/money';
import type { Expense } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';

/** Monthly budget per category (v0.7): a bar and a soft warning from 80 %; it never blocks anything. */
export function BudgetBars({ h, expenses }: { h: Household; expenses: readonly Expense[] }) {
  const { t } = useTranslation();
  const withBudget = h.categoriesOf('expense').filter((c) => c.monthly_budget);
  if (withBudget.length === 0) return null;
  const spent = spentByCategory(expenses);
  return (
    <ul className="mb-5 space-y-3" aria-label={t('finances.budget.title')}>
      {withBudget.map((c) => {
        const used = spent.get(c.id) ?? 0;
        const { ratio, level } = budgetStatus(used, c.monthly_budget!);
        return (
          <li key={c.id}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium">{c.name}</span>
              <span className="tabular text-xs text-muted">{t('finances.budget.used', { spent: h.money(used), budget: h.money(c.monthly_budget!) })}</span>
            </div>
            <ProgressBar value={ratio} label={t('finances.budget.of', { name: c.name })} tone={level === 'ok' ? 'brand' : 'warning'} />
            {level !== 'ok' && (
              <p className={cn('mt-1 text-xs font-medium', level === 'over' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300')}>
                {level === 'over' ? t('finances.budget.over', { amount: h.money(used - c.monthly_budget!) }) : t('finances.budget.near', { pct: Math.round(ratio * 100) })}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
