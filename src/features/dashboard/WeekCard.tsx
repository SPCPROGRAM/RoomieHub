import { CalendarCheck, HandHeart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { addDays, isoWeekday, startOfWeek, todayISO } from '@/domain/dates';
import { weekSummary } from '@/domain/stats';
import type { Household } from '@/hooks/useHousehold';
import { householdFairness, myDebts } from '@/features/stats/fairness';

/**
 * Home: favors that involve me ("Sofía te debe 1 turno") and, on Sunday and Monday, "Tu semana"
 * (the week that is ending / just ended). Renders nothing when there is nothing to say.
 */
export function WeekCard({ h }: { h: Household }) {
  const { t } = useTranslation();
  const today = todayISO(new Date(), h.tz);
  const wd = isoWeekday(today);
  const showWeek = wd === 7 || wd === 1;
  const week = wd === 1 ? addDays(startOfWeek(today), -7) : startOfWeek(today);
  const summary = showWeek ? weekSummary(h.snap.assignments, h.snap.completions, week, h.userId) : null;
  const { owedToMe, iOwe } = myDebts(householdFairness(h, today).debts, h.userId);
  const first = (id: string) => h.fullNameOf(id).replace(/\s*\(.*\)$/, '');
  const hasWeek = summary !== null && summary.houseDue > 0;
  if (!hasWeek && owedToMe.length === 0 && iOwe.length === 0) return null;

  return (
    <section data-section="stats" aria-label={t('weekly.title')} className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      {hasWeek && summary && (
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-(--accent-soft) text-(--accent-ink)">
            <CalendarCheck className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{wd === 1 ? t('weekly.lastWeek') : t('weekly.title')}</p>
            <p className="text-sm text-muted">
              {summary.myDue > 0 ? t('weekly.mine', { done: summary.myDone, total: summary.myDue }) : null} {t('weekly.house', { done: summary.houseDone, total: summary.houseDue })}
            </p>
            {summary.helpers[0] && <p className="mt-0.5 text-xs text-subtle">{t('weekly.topHelper', { name: first(summary.helpers[0].userId), count: summary.helpers[0].favors })}</p>}
          </div>
          <Link to="/stats" className="touch-target shrink-0 text-sm font-medium text-(--accent-ink) hover:underline">
            {t('common.viewAll')}
          </Link>
        </div>
      )}
      {(owedToMe.length > 0 || iOwe.length > 0) && (
        <ul className={hasWeek ? 'mt-3 space-y-1 border-t border-line pt-3 text-sm' : 'space-y-1 text-sm'}>
          {owedToMe.map((d) => (
            <li key={d.debtor} className="flex items-center gap-2">
              <HandHeart className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
              {t('favors.owesYou', { name: first(d.debtor), count: d.turns })}
            </li>
          ))}
          {iOwe.map((d) => (
            <li key={d.creditor} className="flex items-center gap-2">
              <HandHeart className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
              {t('favors.youOwe', { name: first(d.creditor), count: d.turns })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
