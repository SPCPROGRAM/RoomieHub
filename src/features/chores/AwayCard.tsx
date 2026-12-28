import { useState } from 'react';
import { HeartHandshake, Home, Plane, Undo2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { activeAbsences, houseOccupancyFrom } from '@/domain/absences';
import { formatDate, todayISO } from '@/domain/dates';
import type { MemberAbsence } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { AbsenceSheet } from './AbsenceSheet';
import { applyAbsences, pendingCompensation, setTurnsSkipped, settleCompensation, turnsInWindow } from './choreActions';

/**
 * Who is away from home (now or soon) and the way to say "I'm away".
 * `compact`: only shown when someone is away (home screen); otherwise it also invites to use it.
 */
export function AwayCard({ h, compact = false }: { h: Household; compact?: boolean }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const today = todayISO(new Date(), h.tz);
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const list = activeAbsences(h.snap.absences, today).filter((a) => h.activeMembers.some((m) => m.user_id === a.user_id));
  const occupancy = houseOccupancyFrom(memberIds, h.snap.absences, today);
  const comp = pendingCompensation(h, today);
  const [settling, setSettling] = useState<'give' | 'skip' | null>(null);
  const [batching, setBatching] = useState<'skip' | 'restore' | null>(null);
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
  const soloName = occupancy.kind === 'solo' ? h.fullNameOf(occupancy.userId).replace(/\s*\(.*\)$/, '') : '';
  const windowTurns =
    occupancy.kind === 'solo'
      ? turnsInWindow(h.snap.assignments, h.snap.chores, { from: today, to: occupancy.endsOn, userId: occupancy.userId })
      : occupancy.kind === 'empty'
        ? turnsInWindow(h.snap.assignments, h.snap.chores, { from: today, to: occupancy.endsOn })
        : { pending: [], skipped: [] };
  const canBatch =
    h.canWrite &&
    (occupancy.kind === 'empty' || (occupancy.kind === 'solo' && (occupancy.userId === h.userId || h.isAdmin)));

  const skipWindow = async () => {
    if (occupancy.kind === 'normal' || windowTurns.pending.length === 0) return;
    const isEmpty = occupancy.kind === 'empty';
    const count = windowTurns.pending.length;
    const ok = await confirm({
      title: t(isEmpty ? 'away.empty.skipConfirmTitle' : 'away.solo.skipConfirmTitle'),
      message: t(isEmpty ? 'away.empty.skipConfirm' : 'away.solo.skipConfirm', { count, date: day(occupancy.endsOn) }),
    });
    if (!ok) return;
    setBatching('skip');
    const ids = windowTurns.pending.map((a) => a.id);
    await h.run((repo) => setTurnsSkipped(repo, ids, true), { success: t('away.solo.skippedDone', { count: ids.length }) });
    setBatching(null);
  };

  const restoreWindow = async () => {
    if (windowTurns.skipped.length === 0) return;
    setBatching('restore');
    const ids = windowTurns.skipped.map((a) => a.id);
    await h.run((repo) => setTurnsSkipped(repo, ids, false), { success: t('away.solo.restoredDone', { count: ids.length }) });
    setBatching(null);
  };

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

      {occupancy.kind !== 'normal' && (
        <div className="mt-3 rounded-xl bg-amber-50/90 p-3 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/25">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" aria-hidden>
              <Home className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                {occupancy.kind === 'empty'
                  ? t('away.empty.title', { date: day(occupancy.endsOn) })
                  : occupancy.userId === h.userId
                    ? t('away.solo.titleYou', { date: day(occupancy.endsOn) })
                    : t('away.solo.titleOther', { name: soloName, date: day(occupancy.endsOn) })}
              </p>
              <p className="mt-0.5 text-xs text-amber-900/80 dark:text-amber-200/80">
                {occupancy.kind === 'empty' ? t('away.empty.hint') : t('away.solo.hint')}
              </p>
            </div>
          </div>
          {canBatch && (windowTurns.pending.length > 0 || windowTurns.skipped.length > 0) && (
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              {windowTurns.skipped.length > 0 && (
                <Button size="sm" variant="ghost" icon={<Undo2 className="h-3.5 w-3.5" />} loading={batching === 'restore'} disabled={batching !== null} onClick={() => void restoreWindow()}>
                  {t('away.solo.restoreAction', { count: windowTurns.skipped.length })}
                </Button>
              )}
              {windowTurns.pending.length > 0 && (
                <Button size="sm" variant="secondary" loading={batching === 'skip'} disabled={batching !== null} onClick={() => void skipWindow()}>
                  {t('away.solo.skipAction', { count: windowTurns.pending.length })}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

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
            const coverageText =
              now && occupancy.kind === 'empty'
                ? t('away.nobodyHome')
                : now && occupancy.kind === 'solo'
                  ? occupancy.userId === h.userId
                    ? t('away.onlyYouHome')
                    : t('away.onlyOneHome', { name: soloName })
                  : t(mine ? 'away.coveredYou' : 'away.covered');
            return (
              <li key={a.id} className={cn('flex items-center gap-3 rounded-xl bg-white/80 px-3 py-2.5 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-sky-500/15', !now && 'opacity-80')}>
                {m && <Avatar name={m.profile.display_name} color={m.profile.avatar_color} size="sm" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{text}</p>
                  <p className="text-xs text-muted">
                    {a.note ? `${a.note} · ` : ''}
                    {coverageText}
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
