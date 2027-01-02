import { useMemo, useState } from 'react';
import { ArrowLeftRight, Bell, Check, Clock, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { formatDate } from '@/domain/dates';
import type { SwapRequest, UUID } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';

/**
 * Incoming and outgoing turn swap proposals (v0.8).
 * Shown prominently on Home and Chores so the invited roomie sees who asked, which turns and why,
 * and can accept or decline in one tap. First acceptance wins and hides the request for everyone else.
 */
export function SwapRequestsBanner({ h }: { h: Household }) {
  const { t } = useTranslation();
  const [busyId, setBusyId] = useState<UUID | null>(null);
  const choreById = useMemo(() => new Map(h.snap.chores.map((c) => [c.id, c])), [h.snap.chores]);
  const turnById = useMemo(() => new Map(h.snap.assignments.map((a) => [a.id, a])), [h.snap.assignments]);

  const pending = (h.snap.swapRequests ?? []).filter((r) => {
    if (r.status !== 'pending') return false;
    const from = turnById.get(r.from_assignment_id);
    const to = turnById.get(r.to_assignment_id);
    return from?.status === 'pending' && to?.status === 'pending';
  });

  const incoming = pending.filter((r) => r.requested_to === h.userId);
  const outgoing = pending.filter((r) => r.requested_by === h.userId);

  if (incoming.length === 0 && outgoing.length === 0) return null;

  const fmtDate = (iso: string) => formatDate(iso, h.intl, { weekday: 'short', day: 'numeric', month: 'short' });
  const firstName = (uid: UUID) => h.fullNameOf(uid).replace(/\s*\(.*\)$/, '').split(' ')[0] ?? '';

  const respond = async (req: SwapRequest, accept: boolean) => {
    setBusyId(req.id);
    await h.run((repo) => repo.respondSwapRequest(req.id, accept), {
      success: (res) => {
        if (res === 'accepted') return t('chores.swapReq.accepted');
        if (res === 'rejected') return t('chores.swapReq.rejected');
        if (res === 'no_longer_valid') return t('chores.swapReq.noLongerValid');
        return t('chores.swapReq.alreadyResolved');
      },
    });
    setBusyId(null);
  };

  const cancel = async (req: SwapRequest) => {
    setBusyId(req.id);
    await h.run((repo) => repo.cancelSwapRequest(req.id), { success: t('chores.swapReq.cancelled') });
    setBusyId(null);
  };

  // Group outgoing requests by `from_assignment_id` so offering to 2 roomies reads cleanly in 1 line
  const outgoingGroups = new Map<UUID, SwapRequest[]>();
  for (const r of outgoing) {
    const list = outgoingGroups.get(r.from_assignment_id) ?? [];
    list.push(r);
    outgoingGroups.set(r.from_assignment_id, list);
  }

  return (
    <div className="space-y-3">
      {incoming.length > 0 && (
        <section
          aria-label={t('chores.swapReq.pendingTitle', { count: incoming.length })}
          className="rounded-2xl border border-amber-300/80 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm dark:border-amber-500/35 dark:from-amber-500/12 dark:to-surface"
        >
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            <Bell className="h-4 w-4 shrink-0" aria-hidden />
            {t('chores.swapReq.pendingTitle', { count: incoming.length })}
          </p>
          <ul className="space-y-3">
            {incoming.map((req) => {
              const from = turnById.get(req.from_assignment_id)!;
              const to = turnById.get(req.to_assignment_id)!;
              const sender = h.memberById.get(req.requested_by);
              const fromChore = choreById.get(from.chore_id)?.title ?? '—';
              const toChore = choreById.get(to.chore_id)?.title ?? '—';
              const busy = busyId === req.id;
              return (
                <li key={req.id} className="rounded-xl border border-amber-200/80 bg-surface p-3.5 dark:border-amber-500/20">
                  <div className="flex items-start gap-3">
                    {sender && <Avatar name={sender.profile.display_name} color={sender.profile.avatar_color} size="sm" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-ink">{t('chores.swapReq.askedYou', { name: firstName(req.requested_by) })}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {t('chores.swapReq.pair', {
                          fromChore,
                          fromDate: fmtDate(from.due_date),
                          toChore,
                          toDate: fmtDate(to.due_date),
                        })}
                      </p>
                      {req.reason && (
                        <p className="mt-2 rounded-lg bg-amber-50/90 px-2.5 py-1.5 text-xs font-medium text-amber-950 dark:bg-amber-500/15 dark:text-amber-100">
                          «{req.reason}»
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      icon={<Check className="h-4 w-4" />}
                      loading={busy}
                      disabled={!h.canWrite || busyId !== null}
                      onClick={() => void respond(req, true)}
                    >
                      {t('chores.swapReq.accept')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<X className="h-4 w-4" />}
                      disabled={!h.canWrite || busyId !== null}
                      onClick={() => void respond(req, false)}
                    >
                      {t('chores.swapReq.reject')}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {outgoingGroups.size > 0 && (
        <section className="space-y-2">
          {[...outgoingGroups.entries()].map(([fromId, reqs]) => {
            const from = turnById.get(fromId);
            const chore = from ? (choreById.get(from.chore_id)?.title ?? '—') : '—';
            const names = [...new Set(reqs.map((r) => firstName(r.requested_to)))].join(', ');
            return (
              <div
                key={fromId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs text-muted"
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <Clock className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-300" aria-hidden />
                  <span className="min-w-0">
                    <span className="font-medium text-ink">{t('chores.swapReq.outgoing', { names, chore })}</span>
                    {reqs[0]?.reason && <span className="ml-1.5 text-subtle">· «{reqs[0].reason}»</span>}
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {reqs.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={!h.canWrite || busyId !== null}
                      onClick={() => void cancel(r)}
                      className="touch-target inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted hover:bg-sunken hover:text-ink disabled:opacity-50"
                    >
                      <ArrowLeftRight className="h-3 w-3" aria-hidden />
                      {t('chores.swapReq.cancel')} ({firstName(r.requested_to)})
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
