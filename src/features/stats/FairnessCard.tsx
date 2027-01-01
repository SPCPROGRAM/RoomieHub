import { useState } from 'react';
import { Award, ChevronRight, Flame, HandHeart, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import type { FavorDebt, LoadStatus } from '@/domain/stats';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { FavorDetailSheet } from './FavorDetailSheet';
import { householdFairness } from './fairness';

const TONE: Record<LoadStatus, string> = {
  over: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
  fair: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200',
  under: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200',
};
const BAR: Record<LoadStatus, string> = { over: 'bg-amber-500', fair: 'bg-emerald-500', under: 'bg-sky-500' };

/** "Reparto de la carga": who carried how much of the house, favors owed and (optional) streaks. */
export function FairnessCard({ h }: { h: Household }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<FavorDebt | null>(null);
  const f = householdFairness(h);
  const max = Math.max(1, ...f.loads.map((l) => l.load));
  const first = (id: string) => h.fullNameOf(id).replace(/\s*\(.*\)$/, '');
  const activeDebt = selected ? f.debts.find((d) => d.debtor === selected.debtor && d.creditor === selected.creditor) ?? null : null;

  return (
    <Card data-section="stats">
      <CardHeader
        title={t('fairness.title', { count: f.weeks })}
        subtitle={t('fairness.subtitle', { percent: Math.round(f.threshold * 100) })}
        icon={<Scale className="h-4.5 w-4.5" />}
      />
      <CardBody className="space-y-5">
        <ul className="space-y-3">
          {f.loads.map((l) => {
            const m = h.memberById.get(l.userId);
            return (
              <li key={l.userId}>
                <div className="mb-1.5 flex items-center gap-2 text-sm">
                  {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="xs" />}
                  <span className="min-w-0 flex-1 truncate font-medium">{h.fullNameOf(l.userId)}</span>
                  <span className="tabular text-xs text-muted">{t('fairness.points', { count: l.load })}</span>
                  <span className={cn('rounded-full px-2 py-0.5 text-2xs font-semibold', TONE[l.status])}>{t(`fairness.status.${l.status}`)}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-sunken" role="presentation">
                  <div className={cn('h-full rounded-full transition-[width] duration-500', BAR[l.status])} style={{ width: `${(l.load / max) * 100}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-subtle">{t('fairness.howTo')}</p>

        <section aria-labelledby="favors-title" className="border-t border-line pt-4">
          <h3 id="favors-title" className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <HandHeart className="h-4 w-4 text-(--accent-ink)" aria-hidden />
            {t('favors.title')}
          </h3>
          {f.debts.length === 0 ? (
            <p className="text-sm text-subtle">{t('favors.none')}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {f.debts.map((d) => (
                <li key={`${d.debtor}-${d.creditor}`}>
                  <button
                    type="button"
                    onClick={() => setSelected(d)}
                    className="touch-target flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-sunken"
                  >
                    <span className="min-w-0 flex-1">
                      {d.creditor === h.userId
                        ? t('favors.owesYou', { name: first(d.debtor), count: d.turns })
                        : d.debtor === h.userId
                          ? t('favors.youOwe', { name: first(d.creditor), count: d.turns })
                          : t('favors.owes', { debtor: first(d.debtor), creditor: first(d.creditor), count: d.turns })}
                    </span>
                    <span className="shrink-0 text-xs text-muted">{t('favors.detail.why')}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {f.streaks && (
          <section aria-labelledby="streaks-title" className="border-t border-line pt-4">
            <h3 id="streaks-title" className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Flame className="h-4 w-4 text-orange-500" aria-hidden />
              {t('streaks.title')}
            </h3>
            <ul className="space-y-2 text-sm">
              {f.people.map((p) => (
                <li key={p.userId} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{h.fullNameOf(p.userId)}</span>
                  <span className="tabular text-xs text-muted">{t('streaks.weeks', { count: p.streak })}</span>
                  {p.badges.map((b) => (
                    <span key={b} className="inline-flex items-center gap-1 rounded-full bg-(--accent-soft) px-2 py-0.5 text-2xs font-semibold text-(--accent-ink)">
                      <Award className="h-3 w-3" aria-hidden />
                      {t(`streaks.badges.${b}`)}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardBody>
      <FavorDetailSheet h={h} debt={activeDebt} events={f.events} weeks={f.weeks} onClose={() => setSelected(null)} />
    </Card>
  );
}
