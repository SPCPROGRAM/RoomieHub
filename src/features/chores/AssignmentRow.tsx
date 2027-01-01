import { ArrowLeftRight, BellRing, Check, Hand, HandHelping, Home, ListChecks, MessageCircle, MoreVertical, PanelTopOpen, Pencil, Plane, Undo2, UserCheck } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CategoryTag } from '@/components/shared/CategoryTag';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Sheet } from '@/components/ui/Sheet';
import { isAway, isEmptyHouseOn, isSoloOn } from '@/domain/absences';
import { formatDate, todayISO } from '@/domain/dates';
import { displayStatus, type DisplayStatus } from '@/domain/rotation';
import { checklistProgress } from '@/domain/social';
import type { Chore, ChoreAssignment } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { toggleAssignment } from './choreActions';

const STATUS_TONE: Record<DisplayStatus, Tone> = { pending: 'neutral', done: 'success', skipped: 'warning', overdue: 'danger' };

/** Colour strip on the left of a turn: the state is readable before reading any text. */
const STRIP: Record<DisplayStatus | 'today', string> = {
  overdue: 'bg-rose-500',
  today: 'bg-amber-400',
  done: 'bg-emerald-500',
  skipped: 'bg-slate-300 dark:bg-slate-600',
  pending: 'bg-transparent',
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
        'group relative flex items-center gap-3 rounded-2xl border bg-surface py-3 pl-4 pr-3 sm:pl-5 sm:pr-4',
        dx >= SWIPE_DONE && 'border-emerald-400! bg-emerald-50 dark:bg-emerald-500/10',
        dx <= SWIPE_MENU && 'border-(--accent)!',
        // an open menu must sit above the rows after this one
        menu && 'z-30',
        status === 'overdue' ? 'border-rose-200 dark:border-rose-500/30' : dueToday ? 'border-amber-200 dark:border-amber-500/30' : 'border-line',
        done && 'bg-emerald-50/50 dark:bg-emerald-500/5',
        justDone && 'animate-row-done',
        assignment.status === 'skipped' && 'bg-sunken/50 opacity-70',
      )}
    >
      {/* the strip is clipped in its own box: clipping the whole row would also hide the actions menu */}
      <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
        <span className={cn('absolute inset-y-0 left-0 w-1.5 transition-colors', STRIP[dueToday ? 'today' : status])} />
      </span>
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={assignment.status === 'skipped'}
        aria-label={done ? t('chores.undoComplete') : t('chores.complete')}
        aria-pressed={done}
        className={cn(
          'touch-target grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition-all duration-200 active:scale-90 disabled:opacity-40',
          done ? 'animate-check border-emerald-500 bg-emerald-500 text-white shadow-[0_6px_16px_-6px_rgb(16_185_129/0.7)]' : 'border-line text-transparent hover:border-emerald-400 hover:text-emerald-400',
          status === 'overdue' && 'border-rose-300 dark:border-rose-500/50',
          dueToday && 'border-amber-300 dark:border-amber-500/50',
        )}
      >
        <Check className="h-4 w-4" strokeWidth={3} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-md font-medium">
          <span className={cn('strike', done && 'text-muted')} data-done={done}>
            {chore?.title ?? '—'}
          </span>
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <CategoryTag category={chore?.category_id ? h.categoryById.get(chore.category_id) : null} />
          <span className="text-xs text-muted">{t('chores.due', { date: formatDate(assignment.due_date, h.intl, { weekday: 'short', day: 'numeric', month: 'short' }) })}</span>
          {emptyDay ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              <Home className="h-3 w-3" aria-hidden />
              {t('away.empty.badge')}
            </span>
          ) : swapped && (assignment.swapped_at ? (
            <span className="text-xs text-subtle">{t('chores.swappedFrom', { name: h.nameOf(assignment.original_assignee_id) })}</span>
          ) : soloDay ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              <Home className="h-3 w-3" aria-hidden />
              {t('away.solo.badge')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-2xs font-semibold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
              <Plane className="h-3 w-3" aria-hidden />
              {t('away.covers', { name: h.nameOf(assignment.original_assignee_id) })}
            </span>
          ))}
          {offered && (
            <button
              type="button"
              onClick={() => onDetails?.(assignment)}
              className="touch-target inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-2xs font-semibold text-violet-700 dark:bg-violet-500/10 dark:text-violet-300"
            >
              <HandHelping className="h-3 w-3" aria-hidden />
              {assignment.assignee_id === h.userId ? t('turn.youOfferedShort') : t('turn.available')}
            </button>
          )}
          {steps.total > 0 && (
            <span className={cn('inline-flex items-center gap-1 text-xs', steps.done === steps.total ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted')}>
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
      </div>
      <span className="hidden sm:block">
        {dueToday ? <Badge tone="warning">{t('common.today')}</Badge> : <Badge tone={STATUS_TONE[status]}>{t(`chores.status.${status}`)}</Badge>}
      </span>
      {/* on phones only the states that need attention are labelled */}
      {dueToday && (
        <span className="sm:hidden">
          <Badge tone="warning">{t('common.today')}</Badge>
        </span>
      )}
      {(status === 'overdue' || status === 'skipped') && (
        <span className="sm:hidden">
          <Badge tone={STATUS_TONE[status]}>{t(`chores.status.${status}`)}</Badge>
        </span>
      )}
      {member && <Avatar name={member.profile.display_name} color={member.profile.avatar_color} size="sm" />}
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
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-violet-700 hover:bg-sunken dark:text-violet-300"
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
