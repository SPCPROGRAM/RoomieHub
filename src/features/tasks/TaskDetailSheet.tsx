import { AlarmClockPlus, Ban, Check, Clock, Hand, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Sheet } from '@/components/ui/Sheet';
import { displayStatus, isOpen } from '@/domain/adhoc';
import { formatTimeInZone } from '@/domain/dates';
import type { AdhocTask } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { Photo } from '@/features/maintenance/Photo';
import { Discussion } from '@/features/social/Discussion';
import { canDeleteTask, completeTask, STATUS_TONE, deleteTask, setTaskStatus, snoozeTask, startTask, takeTask, timezoneOf } from './taskActions';

/** One task with an exact time: what, when, who, its actions and the conversation about it. */
export function TaskDetailSheet({ h, task, onClose }: { h: Household; task: AdhocTask | null; onClose: () => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const tz = timezoneOf(h);
  if (!task) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  const status = displayStatus(task);
  const open = isOpen(task);
  const available = task.assignee_id === null;
  const turn = task.linked_assignment_id ? h.snap.assignments.find((a) => a.id === task.linked_assignment_id) : undefined;
  const when = new Intl.DateTimeFormat(h.intl, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(task.scheduled_at));
  const act = (fn: () => Promise<{ ok: boolean }>) => async () => {
    if ((await fn()).ok) onClose();
  };
  const remove = async () => {
    if (!(await confirm({ title: t('tasks.actions.delete'), message: task.title, danger: true, confirmLabel: t('common.delete') }))) return;
    await act(() => deleteTask(h, task, t))();
  };

  return (
    <Sheet open onClose={onClose} title={task.title} size="sm">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', STATUS_TONE[status])}>{t(`tasks.status.${status}`)}</span>
          <span className="inline-flex items-center gap-1.5 text-muted first-letter:uppercase">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {when}
          </span>
        </div>
        <dl className="space-y-1 text-sm">
          <div className="flex gap-2">
            <dt className="text-subtle">{t('tasks.who')}</dt>
            <dd className="font-medium">{available ? t('tasks.available') : h.fullNameOf(task.assignee_id)}</dd>
          </div>
          {task.duration_min && (
            <div className="flex gap-2">
              <dt className="text-subtle">{t('tasks.duration')}</dt>
              <dd>{t('tasks.minutes', { count: task.duration_min })}</dd>
            </div>
          )}
          <p className="text-xs text-subtle">{t('tasks.by', { name: h.fullNameOf(task.created_by) })}</p>
          {task.status === 'done' && task.done_at && <p className="text-xs text-emerald-700 dark:text-emerald-300">{t('tasks.doneBy', { name: h.fullNameOf(task.done_by), time: formatTimeInZone(task.done_at, h.intl, tz) })}</p>}
          {turn && <p className="text-xs text-subtle">{t('tasks.linkedTurn', { name: h.fullNameOf(turn.assignee_id) })}</p>}
        </dl>
        {task.note && <p className="whitespace-pre-wrap rounded-xl bg-sunken px-3 py-2 text-sm">{task.note}</p>}
        {task.photo_paths.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {task.photo_paths.map((p) => (
              <Photo key={p} path={p} canRemove={false} onRemove={() => undefined} />
            ))}
          </div>
        )}

        <div className="grid gap-2">
          {open && available && (
            <Button icon={<Hand className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void act(() => takeTask(h, task, t))()}>
              {t('tasks.actions.take')}
            </Button>
          )}
          {open && (
            <Button icon={<Check className="h-4 w-4" />} variant={available ? 'secondary' : 'primary'} disabled={!h.canWrite} onClick={() => void act(() => completeTask(h, task, t))()}>
              {t('tasks.actions.done')}
            </Button>
          )}
          {task.status === 'planned' && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" icon={<Play className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void act(() => startTask(h, task, t))()}>
                {t('tasks.actions.start')}
              </Button>
              <Button variant="secondary" icon={<AlarmClockPlus className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void act(() => snoozeTask(h, task, t))()}>
                {t('tasks.actions.snooze')}
              </Button>
            </div>
          )}
          {open && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" icon={<X className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void act(() => setTaskStatus(h, task, 'not_done', t))()}>
                {t('tasks.actions.notDone')}
              </Button>
              <Button variant="ghost" icon={<Ban className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void act(() => setTaskStatus(h, task, 'cancelled', t))()}>
                {t('tasks.actions.cancel')}
              </Button>
            </div>
          )}
          {!open && (
            <Button variant="secondary" icon={<RotateCcw className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void act(() => setTaskStatus(h, task, 'planned', t))()}>
              {t('tasks.actions.reopen')}
            </Button>
          )}
          {canDeleteTask(h, task) && (
            <Button variant="ghost" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10" icon={<Trash2 className="h-4 w-4" />} disabled={!h.canWrite} onClick={() => void remove()}>
              {t('tasks.actions.delete')}
            </Button>
          )}
        </div>
        <Discussion h={h} entity="adhoc" id={task.id} />
      </div>
    </Sheet>
  );
}
