import { ArrowLeftRight, Check, MoreVertical, Pencil, Plane, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CategoryTag } from '@/components/shared/CategoryTag';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, type Tone } from '@/components/ui/Badge';
import { formatDate, todayISO } from '@/domain/dates';
import { displayStatus, type DisplayStatus } from '@/domain/rotation';
import type { Chore, ChoreAssignment } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { toggleAssignment } from './choreActions';

const STATUS_TONE: Record<DisplayStatus, Tone> = { pending: 'neutral', done: 'success', skipped: 'warning', overdue: 'danger' };

/** Colour strip on the left of a turn: the state is readable before reading any text. */
const STRIP: Record<DisplayStatus | 'today', string> = {
  overdue: 'before:bg-rose-500',
  today: 'before:bg-amber-400',
  done: 'before:bg-emerald-500',
  skipped: 'before:bg-slate-300 dark:before:bg-slate-600',
  pending: 'before:bg-transparent',
};

export function AssignmentRow({ h, assignment, chore, onSwap, onEdit }: { h: Household; assignment: ChoreAssignment; chore: Chore | undefined; onSwap: (a: ChoreAssignment) => void; onEdit: (c: Chore) => void }) {
  const { t } = useTranslation();
  const [menu, setMenu] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const today = todayISO();
  const status = displayStatus(assignment, today);
  const dueToday = status === 'pending' && assignment.due_date === today;
  const member = h.memberById.get(assignment.assignee_id);
  const done = assignment.status === 'done';
  const swapped = assignment.assignee_id !== assignment.original_assignee_id;

  const toggle = async () => {
    const r = await toggleAssignment(h, assignment, t);
    setJustDone(r.ok && !done);
  };

  return (
    <li
      className={cn(
        'group relative flex items-center gap-3 overflow-hidden rounded-2xl border bg-surface py-3 pl-4 pr-3 transition-colors duration-300 sm:pl-5 sm:pr-4',
        'before:absolute before:inset-y-0 before:left-0 before:w-1.5 before:transition-colors',
        STRIP[dueToday ? 'today' : status],
        status === 'overdue' ? 'border-rose-200 dark:border-rose-500/30' : dueToday ? 'border-amber-200 dark:border-amber-500/30' : 'border-line',
        done && 'bg-emerald-50/50 dark:bg-emerald-500/5',
        justDone && 'animate-row-done',
        assignment.status === 'skipped' && 'bg-sunken/50 opacity-70',
      )}
    >
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={!h.canWrite || assignment.status === 'skipped'}
        aria-label={done ? t('chores.undoComplete') : t('chores.complete')}
        aria-pressed={done}
        className={cn(
          'grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition-all duration-200 active:scale-90 disabled:opacity-40',
          done ? 'animate-check border-emerald-500 bg-emerald-500 text-white shadow-[0_6px_16px_-6px_rgb(16_185_129/0.7)]' : 'border-line text-transparent hover:border-emerald-400 hover:text-emerald-400',
          status === 'overdue' && 'border-rose-300 dark:border-rose-500/50',
          dueToday && 'border-amber-300 dark:border-amber-500/50',
        )}
      >
        <Check className="h-4 w-4" strokeWidth={3} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">
          <span className={cn('strike', done && 'text-muted')} data-done={done}>
            {chore?.title ?? '—'}
          </span>
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <CategoryTag category={chore?.category_id ? h.categoryById.get(chore.category_id) : null} />
          <span className="text-xs text-muted">{t('chores.due', { date: formatDate(assignment.due_date, h.intl, { weekday: 'short', day: 'numeric', month: 'short' }) })}</span>
          {swapped && (assignment.swapped_at ? (
            <span className="text-xs text-subtle">{t('chores.swappedFrom', { name: h.nameOf(assignment.original_assignee_id) })}</span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
              <Plane className="h-3 w-3" aria-hidden />
              {t('away.covers', { name: h.nameOf(assignment.original_assignee_id) })}
            </span>
          ))}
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
          onClick={() => setMenu((v) => !v)}
          className="grid h-8 w-8 place-items-center rounded-lg text-subtle hover:bg-sunken hover:text-ink"
          aria-label={t('common.actions')}
          aria-expanded={menu}
          disabled={!h.canWrite}
        >
          <MoreVertical className="h-4 w-4" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} aria-hidden />
            <div className="absolute right-0 top-9 z-20 w-56 animate-pop rounded-xl border border-line bg-elevated p-1 shadow-float" role="menu">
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
              {assignment.status === 'pending' && (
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
    </li>
  );
}
