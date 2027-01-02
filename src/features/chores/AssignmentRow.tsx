import { ArrowLeftRight, BellRing, Check, Hand, HandHelping, Home, ListChecks, MessageCircle, MoreVertical, PanelTopOpen, Pencil, Plane, Undo2, UserCheck } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CategoryTag } from '@/components/shared/CategoryTag';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Sheet } from '@/components/ui/Sheet';
import { isAway, isEmptyHouseOn, isSoloOn } from '@/domain/absences';
import { formatDate, todayISO } from '@/domain/dates';
import { displayStatus, type DisplayStatus } from '@/domain/rotation';
import { checklistProgress } from '@/domain/social';
import type { Chore, ChoreAssignment } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { toggleAssignment } from './choreActions';

/** Colour strip on the left of a turn: calm mockup semantics (sage, terracotta, slate-indigo). */
const STRIP: Record<DisplayStatus | 'today' | 'away', string> = {
  overdue: 'bg-terra-600',
  away: 'bg-terra-400',
  today: 'bg-sage-500',
  done: 'bg-sage-500',
  skipped: 'bg-slate-300 dark:bg-slate-600',
  pending: 'bg-brand-400/75 dark:bg-brand-400/60',
};

/** Room the actions menu needs below its button; with less it opens upwards, clear of the bottom bar. */
const MENU_ROOM = 300;

/** Swipe on a phone: this far to the right marks the turn done, this far to the left opens its options. */
const SWIPE_DONE = 80;
const SWIPE_MENU = -64;

export function AssignmentRow({
  h,
  assignment,
  chore,
  onSwap,
  onEdit,
  onDetails,
  comments = 0,
}: {
  h: Household;
  assignment: ChoreAssignment;
  chore: Chore | undefined;
  onSwap: (a: ChoreAssignment) => void;
  onEdit: (c: Chore) => void;
  /** Open the turn sheet (offer/take, steps, photo, comments). */
  onDetails?: (a: ChoreAssignment) => void;
  /** Comments on this turn (badge). */
  comments?: number;
}) {
  const { t } = useTranslation();
  const [menu, setMenu] = useState(false);
  const [menuUp, setMenuUp] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const [whoDidItOpen, setWhoDidItOpen] = useState(false);
  const today = todayISO(new Date(), h.tz);
  const status = displayStatus(assignment, today);
  const dueToday = status === 'pending' && assignment.due_date === today;
  const member = h.memberById.get(assignment.assignee_id);
  const done = assignment.status === 'done';
  const mine = assignment.assignee_id === h.userId;
  const swapped = assignment.assignee_id !== assignment.original_assignee_id;
  const memberIds = h.activeMembers.map((m) => m.user_id);
  const soloDay = isSoloOn(memberIds, h.snap.absences, assignment.due_date);
  const emptyDay = isEmptyHouseOn(memberIds, h.snap.absences, assignment.due_date);
  const imAway = isAway(h.snap.absences, h.userId, assignment.due_date);
  // remind someone else's pending turn, once a day (the server enforces it too)
  const canNudge = assignment.status === 'pending' && !mine && chore?.archived_at === null && !emptyDay;
  const canSwap = assignment.status === 'pending' && !soloDay && !emptyDay;
  const nudgedToday = (h.snap.nudges ?? []).some((n) => n.assignment_id === assignment.id && n.sent_on === today);
  const offered = assignment.status === 'pending' && !!assignment.offered_at;
  const canOffer = assignment.status === 'pending' && mine && chore?.archived_at === null && (offered || (!soloDay && !emptyDay));
  const canTake = offered && !mine && !imAway && chore?.archived_at === null;
  const steps = checklistProgress(chore?.checklist, assignment.checklist_done);
  const assigneeFirst = h.fullNameOf(assignment.assignee_id).replace(/\s*\(.*\)$/, '');

  const nudge = async () => {
    const name = assigneeFirst;
    await h.run((repo) => repo.nudgeAssignment(assignment.id), {
      success: (r) => (r === 'already' ? t('chores.nudge.already', { name }) : h.mode === 'demo' ? t('chores.nudge.sentDemo', { name }) : t('chores.nudge.sent', { name })),
    });
  };

  const offer = async (value: boolean) => {
    await h.run((repo) => repo.offerAssignment(assignment.id, value), {
      success: value ? t('turn.offered') : t('turn.offerWithdrawn'),
    });
  };

  const take = async () => {
    await h.run((repo) => repo.takeAssignment(assignment.id), {
      success: t('turn.taken', { name: h.fullNameOf(assignment.offered_by ?? assignment.assignee_id).replace(/\s*\(.*\)$/, '') }),
    });
  };

  const runToggle = async (completedBy?: string) => {
    const r = await toggleAssignment(h, assignment, t, completedBy);
    setJustDone(r.ok && !done);
  };

  const toggle = async () => {
    if (!done && !mine) {
      setWhoDidItOpen(true);
      return;
    }
    await runToggle();
  };

  // --- swipe (touch only; vertical scrolling stays with the browser through touch-action: pan-y)
  const swipe = useRef<{ id: number; x: number; y: number; active: boolean } | null>(null);
  const swallowClick = useRef(false);
  const [dx, setDx] = useState(0);
  const canSwipe = h.canWrite && assignment.status !== 'skipped';

  const onPointerDown = (e: PointerEvent<HTMLLIElement>) => {
    if (e.pointerType !== 'touch' || !canSwipe || menu) return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLLIElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!s.active) {
      if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) {
        swipe.current = null; // the person is scrolling
        return;
      }
      if (Math.abs(mx) < 12 || Math.abs(mx) < Math.abs(my) * 1.5) return;
      s.active = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setDx(Math.max(-90, Math.min(110, mx)));
  };
  const onPointerEnd = (e: PointerEvent<HTMLLIElement>) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s?.active) return;
    // the finger that swiped must not also press the button it started on
    swallowClick.current = true;
    window.setTimeout(() => (swallowClick.current = false), 400);
    const moved = dx;
    setDx(0);
    if (moved >= SWIPE_DONE) void toggle();
    else if (moved <= SWIPE_MENU) {
      setMenuUp(window.innerHeight - e.currentTarget.getBoundingClientRect().bottom < MENU_ROOM);
      setMenu(true);
    }
  };

  const coveredAway = swapped && !assignment.swapped_at && !soloDay && !emptyDay;
  const stripKey = status === 'overdue' ? 'overdue' : coveredAway ? 'away' : dueToday ? 'today' : status;

  return (
    <li
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
      style={{
        touchAction: 'pan-y',
        transform: dx ? `translateX(${dx}px)` : undefined,
        transition: dx ? 'none' : 'transform 250ms cubic-bezier(0.2, 0.8, 0.2, 1), background-color 300ms, border-color 300ms',
      }}
      className={cn(
        'group relative rounded-2xl border bg-surface py-3.5 pl-4 pr-3 sm:pl-5 sm:pr-4',
        dx >= SWIPE_DONE && 'border-sage-400! bg-sage-50 dark:bg-sage-500/10',
        dx <= SWIPE_MENU && 'border-(--accent)!',
        // an open menu must sit above the rows after this one
        menu && 'z-30',
        status === 'overdue' ? 'border-terra-300 dark:border-terra-500/35' : dueToday ? 'border-sage-300 dark:border-sage-500/30' : 'border-line',
        done && 'bg-sage-50/55 dark:bg-sage-500/5',
        justDone && 'animate-row-done',
        assignment.status === 'skipped' && 'bg-sunken/50 opacity-70',
      )}
    >
      {/* the strip is clipped in its own box: clipping the whole row would also hide the actions menu */}
      <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
        <span className={cn('absolute inset-y-0 left-0 w-1.5 transition-colors', STRIP[stripKey])} />
      </span>

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-md font-semibold text-ink">
                <span className={cn('strike', done && 'text-muted')} data-done={done}>
                  {chore?.title ?? '—'}
                </span>
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
                <span>
                  {dueToday
                    ? t('common.today')
                    : formatDate(assignment.due_date, h.intl, { weekday: 'short', day: 'numeric', month: 'short' })}
                </span>
                <span aria-hidden>·</span>
                <span className="inline-flex items-center gap-1.5">
                  <span>{t('chores.assignedTo')}:</span>
                  {member && <Avatar name={member.profile.display_name} color={member.profile.avatar_color} size="xs" />}
                  <span className="font-medium text-ink">{mine ? t('common.you') : assigneeFirst}</span>
                </span>
                <CategoryTag category={chore?.category_id ? h.categoryById.get(chore.category_id) : null} />
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {status === 'overdue' && <Badge tone="danger">{t('chores.status.overdue')}</Badge>}
              {status === 'skipped' && <Badge tone="warning">{t('chores.status.skipped')}</Badge>}
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    if (!menu) setMenuUp(window.innerHeight - e.currentTarget.getBoundingClientRect().bottom < MENU_ROOM);
                    setMenu((v) => !v);
                  }}
                  className="touch-target grid h-8 w-8 place-items-center rounded-lg text-subtle hover:bg-sunken hover:text-ink"
                  aria-label={t('common.actions')}
                  aria-expanded={menu}
                  disabled={!h.canWrite}
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
                {menu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} aria-hidden />
                    <div className={cn('absolute right-0 z-20 w-56 animate-pop rounded-xl border border-line bg-elevated p-1 shadow-float', menuUp ? 'bottom-9' : 'top-9')} role="menu">
                      {onDetails && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken"
                          onClick={() => {
                            setMenu(false);
                            onDetails(assignment);
                          }}
                        >
                          <PanelTopOpen className="h-4 w-4" aria-hidden />
                          {t('turn.details')}
                        </button>
                      )}
                      {chore && chore.archived_at === null && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken"
                          onClick={() => {
                            setMenu(false);
                            onEdit(chore);
                          }}
                        >
                          <Pencil className="h-4 w-4" aria-hidden />
                          {t('chores.editOrDelete')}
                        </button>
                      )}
                      {canNudge && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={nudgedToday}
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken disabled:cursor-default disabled:text-subtle disabled:hover:bg-transparent"
                          onClick={() => {
                            setMenu(false);
                            void nudge();
                          }}
                        >
                          <BellRing className="h-4 w-4" aria-hidden />
                          {nudgedToday ? t('chores.nudge.done') : t('chores.nudge.action', { name: h.fullNameOf(assignment.assignee_id).replace(/\s*\(.*\)$/, '') })}
                        </button>
                      )}
                      {canOffer && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken"
                          onClick={() => {
                            setMenu(false);
                            void offer(!offered);
                          }}
                        >
                          <Hand className="h-4 w-4" aria-hidden />
                          {offered ? t('turn.withdraw') : t('turn.offer')}
                        </button>
                      )}
                      {canTake && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-brand-700 hover:bg-sunken dark:text-brand-300"
                          onClick={() => {
                            setMenu(false);
                            void take();
                          }}
                        >
                          <HandHelping className="h-4 w-4" aria-hidden />
                          {t('turn.take')}
                        </button>
                      )}
                      {canSwap && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken"
                          onClick={() => {
                            setMenu(false);
                            onSwap(assignment);
                          }}
                        >
                          <ArrowLeftRight className="h-4 w-4" aria-hidden />
                          {t('chores.swap')}
                        </button>
                      )}
                      {assignment.status !== 'done' && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken"
                          onClick={() => {
                            setMenu(false);
                            void h.run((repo) => repo.setAssignmentSkipped(assignment.id, assignment.status !== 'skipped'));
                          }}
                        >
                          <Undo2 className="h-4 w-4" aria-hidden />
                          {assignment.status === 'skipped' ? t('chores.unskip') : t('chores.skip')}
                        </button>
                      )}
                      {assignment.status === 'done' && (
                        <button
                          type="button"
                          role="menuitem"
                          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-sunken"
                          onClick={() => {
                            setMenu(false);
                            void toggle();
                          }}
                        >
                          <Undo2 className="h-4 w-4" aria-hidden />
                          {t('chores.undoComplete')}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Badges row (away / solo / offered / steps / comments) */}
          {(emptyDay || swapped || offered || steps.total > 0 || comments > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {emptyDay ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-2xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                  <Home className="h-3 w-3" aria-hidden />
                  {t('away.empty.badge')}
                </span>
              ) : swapped && (assignment.swapped_at ? (
                <span className="text-xs text-subtle">{t('chores.swappedFrom', { name: h.nameOf(assignment.original_assignee_id) })}</span>
              ) : soloDay ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-2xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                  <Home className="h-3 w-3" aria-hidden />
                  {t('away.solo.badge')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-terra-500 px-2.5 py-0.5 text-2xs font-semibold text-white dark:bg-terra-600">
                  <Plane className="h-3 w-3" aria-hidden />
                  {t('away.covers', { name: h.nameOf(assignment.original_assignee_id) })}
                </span>
              ))}
              {offered && (
                <button
                  type="button"
                  onClick={() => onDetails?.(assignment)}
                  className="touch-target inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-2xs font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                >
                  <HandHelping className="h-3 w-3" aria-hidden />
                  {assignment.assignee_id === h.userId ? t('turn.youOfferedShort') : t('turn.available')}
                </button>
              )}
              {steps.total > 0 && (
                <span className={cn('inline-flex items-center gap-1 text-xs', steps.done === steps.total ? 'text-sage-600 dark:text-sage-300' : 'text-muted')}>
                  <ListChecks className="h-3.5 w-3.5" aria-hidden />
                  <span aria-label={t('turn.progressLabel', { done: steps.done, total: steps.total })}>
                    {steps.done}/{steps.total}
                  </span>
                </span>
              )}
              {comments > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted">
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                  <span aria-label={t('turn.commentsLabel', { count: comments })}>{comments}</span>
                </span>
              )}
            </div>
          )}

          {/* Direct visible action buttons (Hecho ✓ + Pedir cambio) matching the calm card design */}
          {assignment.status !== 'skipped' && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void toggle()}
                aria-label={done ? t('chores.undoComplete') : t('chores.complete')}
                aria-pressed={done}
                className={cn(
                  'pressable inline-flex h-8 touch:h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors',
                  done
                    ? 'animate-check border-sage-500 bg-sage-600 text-white dark:bg-sage-500 dark:text-brand-950'
                    : 'border-sage-300 bg-sage-50 text-sage-700 hover:bg-sage-100 dark:border-sage-500/35 dark:bg-sage-500/15 dark:text-sage-200',
                )}
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2.8} aria-hidden />
                {t('chores.doneShort')}
              </button>
              {canSwap && h.canWrite && (
                <button
                  type="button"
                  onClick={() => onSwap(assignment)}
                  className="pressable inline-flex h-8 touch:h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-brand-700 hover:bg-sunken dark:text-brand-300"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
                  {t('chores.askSwap')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <Sheet
        open={whoDidItOpen}
        onClose={() => setWhoDidItOpen(false)}
        title={t('chores.completeFor.title', { chore: chore?.title ?? '—' })}
        description={t('chores.completeFor.hint', { name: assigneeFirst })}
        size="sm"
      >
        <div className="space-y-2.5">
          <button
            type="button"
            className="flex w-full items-start gap-3 rounded-xl border border-line bg-surface p-3.5 text-left transition-colors hover:border-brand-400 hover:bg-sunken"
            onClick={() => {
              setWhoDidItOpen(false);
              void runToggle(assignment.assignee_id);
            }}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" aria-hidden>
              <UserCheck className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{t('chores.completeFor.assignee', { name: assigneeFirst })}</span>
              <span className="mt-0.5 block text-xs text-muted">{t('chores.completeFor.assigneeHint')}</span>
            </span>
          </button>
          <button
            type="button"
            className="flex w-full items-start gap-3 rounded-xl border border-line bg-surface p-3.5 text-left transition-colors hover:border-brand-400 hover:bg-sunken"
            onClick={() => {
              setWhoDidItOpen(false);
              void runToggle();
            }}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" aria-hidden>
              <HandHelping className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{t('chores.completeFor.me')}</span>
              <span className="mt-0.5 block text-xs text-muted">{t('chores.completeFor.meHint', { name: assigneeFirst })}</span>
            </span>
          </button>
        </div>
      </Sheet>
    </li>
  );
}
