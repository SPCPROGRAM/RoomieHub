import { Check, Clock, Hand, Link2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Avatar } from '@/components/ui/Avatar';
import { displayStatus, isOpen } from '@/domain/adhoc';
import { formatTimeInZone } from '@/domain/dates';
import type { AdhocTask } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { completeTask, STATUS_TONE, takeTask, timezoneOf } from './taskActions';

/** One task with an exact time: tap opens its detail (?task=<id>); the round button completes it. */
export function AdhocTaskItem({ h, task, showDay = false }: { h: Household; task: AdhocTask; showDay?: boolean }) {
  const { t } = useTranslation();
  const [, setParams] = useSearchParams();
  const tz = timezoneOf(h);
  const status = displayStatus(task);
  const open = isOpen(task);
  const member = task.assignee_id ? h.memberById.get(task.assignee_id) : undefined;
  const time = formatTimeInZone(task.scheduled_at, h.intl, tz);
  const day = showDay ? new Intl.DateTimeFormat(h.intl, { weekday: 'short', day: 'numeric', timeZone: tz }).format(new Date(task.scheduled_at)) : null;
  const available = task.assignee_id === null;

  const openDetail = () =>
    setParams(
      (p) => {
        p.set('task', task.id);
        return p;
      },
      { replace: false },
    );

  return (
    <li className={cn('flex items-center gap-3 rounded-xl px-2 py-2', status === 'unconfirmed' && 'bg-rose-50/60 dark:bg-rose-500/5')}>
      {open && available ? (
        <button
          type="button"
          onClick={() => void takeTask(h, task, t)}
          disabled={!h.canWrite}
          aria-label={`${t('tasks.actions.take')}: ${task.title}`}
          className="touch-target pressable grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-dashed border-(--accent) text-(--accent-ink) disabled:opacity-50"
        >
          <Hand className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => open && void completeTask(h, task, t)}
          disabled={!open}
          aria-label={`${t('tasks.actions.done')}: ${task.title}`}
          className={cn(
            'touch-target pressable grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition-colors disabled:cursor-default',
            task.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-line text-transparent hover:border-(--accent) hover:text-(--accent-ink)',
          )}
        >
          <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
        </button>
      )}
      <button type="button" onClick={openDetail} className="min-h-11 min-w-0 flex-1 text-left">
        <span className={cn('block truncate text-sm font-medium', !open && task.status !== 'done' && 'text-subtle line-through', task.status === 'done' && 'text-muted')}>{task.title}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-subtle">
          <Clock className="h-3 w-3" aria-hidden />
          <span className="tabular">{day ? `${day} · ${time}` : time}</span>
          {task.linked_assignment_id && <Link2 className="h-3 w-3" aria-label={t('tasks.linkToggle')} />}
          <span aria-hidden>·</span>
          <span className="truncate">{available ? t('tasks.available') : h.nameOf(task.assignee_id)}</span>
        </span>
      </button>
      {member && !available && <Avatar name={member.profile.display_name} color={member.profile.avatar_color} size="sm" />}
      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-2xs font-semibold', STATUS_TONE[status])}>{t(`tasks.status.${status}`)}</span>
    </li>
  );
}
