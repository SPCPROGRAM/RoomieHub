import { useState } from 'react';
import { HeartHandshake, Plane, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { activeAbsences } from '@/domain/absences';
import { formatDate, todayISO } from '@/domain/dates';
import type { MemberAbsence } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { AbsenceSheet } from './AbsenceSheet';
import { applyAbsences, pendingCompensation, settleCompensation } from './choreActions';

/**
 * Who is away from home (now or soon) and the way to say "I'm away".
 * `compact`: only shown when someone is away (home screen); otherwise it also invites to use it.
 */
export function AwayCard({ h, compact = false }: { h: Household; compact?: boolean }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const today = todayISO(new Date(), h.tz);
  const list = activeAbsences(h.snap.absences, today).filter((a) => h.activeMembers.some((m) => m.user_id === a.user_id));
  const comp = pendingCompensation(h, today);
  const [settling, setSettling] = useState<'give' | 'skip' | null>(null);
  if (compact && list.length === 0 && !comp) return null;

  const settle = async (giveBack: boolean) => {
    if (!comp) return;
    setSettling(giveBack ? 'give' : 'skip');
    let moved = 0;
    await h.run(
      async (repo) => {
        moved = await settleCompensation(repo, h, comp.absence, giveBack);
      },
      { success: () => (giveBack ? t('away.compensation.done', { count: moved }) : t('away.compensation.skipped')) },
    );
    setSettling(null);
  };
  const helpers = comp ? comp.plan.coveredBy.map((c) => h.fullNameOf(c.userId).replace(/\s*\(.*\)$/, '')) : [];
  const coveredCount = comp ? comp.plan.coveredBy.reduce((s, c) => s + c.count, 0) : 0;

  const day = (d: string) => formatDate(d, h.intl, { day: 'numeric', month: 'short' });
  const canRemove = (a: MemberAbsence) => a.user_id === h.userId || h.isAdmin;
  const remove = async (a: MemberAbsence) => {
    if (!(await confirm({ title: t('away.remove'), message: `${h.fullNameOf(a.user_id)} · ${day(a.starts_on)} – ${day(a.ends_on)}` }))) return;
    await h.run(
      async (repo) => {
        await repo.deleteAbsence(a.id);
        await applyAbsences(repo, h, (h.snap.absences ?? []).filter((x) => x.id !== a.id));
      },
      { success: t('away.removed') },
    );
  };

  return (
    <section data-section="calendar" className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 dark:border-sky-500/25 dark:from-sky-500/10 dark:to-transparent">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 animate-float place-items-center rounded-xl bg-sky-500 text-white shadow-[0_8px_20px_-8px_rgb(14_165_233/0.8)]" aria-hidden>
          <Plane className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-sky-950 dark:text-sky-100">{t('away.title')}</p>
          {list.length === 0 && <p className="text-xs text-sky-900/70 dark:text-sky-200/70">{t('away.nobodyAway')}</p>}
        </div>
        <Button size="sm" variant="secondary" className="border-sky-200 dark:border-sky-500/30" disabled={!h.canWrite} onClick={() => setOpen(true)}>
          {h.isAdmin ? t('away.markAway') : t('away.imAway')}
        </Button>
      </div>

      {comp && (
        <div className="mt-3 rounded-xl bg-white/90 p-3 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-sky-500/15">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" aria-hidden>
              <HeartHandshake className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{t('away.compensation.title', { names: new Intl.ListFormat(h.intl, { type: 'conjunction' }).format(helpers), count: coveredCount })}</p>
              <p className="mt-0.5 text-xs text-muted">
                {comp.plan.changes.length > 0 ? t('away.compensation.hint', { count: comp.plan.changes.length }) : t('away.compensation.nothingYet')}
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" loading={settling === 'skip'} disabled={!h.canWrite || settling !== null} onClick={() => void settle(false)}>
              {t('away.compensation.no')}
            </Button>
            {comp.plan.changes.length > 0 && (
              <Button size="sm" loading={settling === 'give'} disabled={!h.canWrite || settling !== null} onClick={() => void settle(true)}>
                {t('away.compensation.yes', { count: comp.plan.changes.length })}
              </Button>
            )}
          </div>
        </div>
      )}

      {list.length > 0 && (
        <ul className="stagger mt-3 space-y-2">
          {list.map((a) => {
            const m = h.memberById.get(a.user_id);
            const now = a.starts_on <= today;
            const mine = a.user_id === h.userId;
            const name = h.fullNameOf(a.user_id).replace(/\s*\(.*\)$/, '');
            const text = now
              ? t(mine ? 'away.awayNowYou' : 'away.awayNow', { name, date: day(a.ends_on) })
              : t(mine ? 'away.awaySoonYou' : 'away.awaySoon', { name, from: day(a.starts_on), to: day(a.ends_on) });
            return (
              <li key={a.id} className={cn('flex items-center gap-3 rounded-xl bg-white/80 px-3 py-2.5 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-sky-500/15', !now && 'opacity-80')}>
                {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="sm" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{text}</p>
                  <p className="text-xs text-muted">
                    {a.note ? `${a.note} · ` : ''}
                    {t(mine ? 'away.coveredYou' : 'away.covered')}
                  </p>
                </div>
                {canRemove(a) && (
                  <button
                    type="button"
                    onClick={() => void remove(a)}
                    disabled={!h.canWrite}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-subtle hover:bg-sunken hover:text-ink"
                    aria-label={t('away.remove')}
                    title={t('away.remove')}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AbsenceSheet h={h} open={open} onClose={() => setOpen(false)} />
    </section>
  );
}
