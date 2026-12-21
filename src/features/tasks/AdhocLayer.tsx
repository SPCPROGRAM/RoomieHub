import { useEffect, useRef } from 'react';
import { AlarmClockPlus, Ban, Check, Clock, Hand, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Sheet } from '@/components/ui/Sheet';
import { displayStatus, isOpen } from '@/domain/adhoc';
import { formatTimeInZone } from '@/domain/dates';
import type { AdhocTask } from '@/domain/types';
import { useHousehold, type Household } from '@/hooks/useHousehold';
import { cn } from '@/lib/cn';
import { useApartment } from '@/providers/ApartmentProvider';
import { useToast } from '@/providers/ToastProvider';
import { Photo } from '@/features/maintenance/ReportDetailSheet';
import { AdhocTaskSheet } from './AdhocTaskSheet';
import { canDeleteTask, completeTask, STATUS_TONE, deleteTask, setTaskStatus, snoozeTask, startTask, takeTask, tasksOf, timezoneOf } from './taskActions';
import { Discussion } from '@/features/social/Discussion';

/** Screens with the floating "Marcar tarea" button. */
const FAB_PATHS = ['/', '/chores', '/calendar'];

/**
 * Tasks with an exact time, app-wide: the floating button and its form (?mark=1), the task detail
 * (?task=<id>) and the push-notification buttons (?task=<id>&action=done|snooze).
 */
export function AdhocLayer() {
  const { snapshot } = useApartment();
  if (!snapshot) return null;
  return <AdhocLayerInner />;
}

function AdhocLayerInner() {
  const { t } = useTranslation();
  const h = useHousehold();
  const toast = useToast();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const marking = params.get('mark') === '1';
  const taskId = params.get('task');
  const action = params.get('action');
  const task = taskId ? (tasksOf(h).find((x) => x.id === taskId) ?? null) : null;
  const handled = useRef<string | null>(null);

  const clear = (...keys: string[]) =>
    setParams(
      (p) => {
        for (const k of keys) p.delete(k);
        return p;
      },
      { replace: true },
    );

  // push buttons: perform once, then show the task
  useEffect(() => {
    if (!taskId || !action) return;
    const key = `${taskId}:${action}`;
    if (handled.current === key) return;
    handled.current = key;
    if (!task) {
      toast.info(t('tasks.notFound'));
      clear('task', 'action');
      return;
    }
    if (action === 'done' && isOpen(task)) void completeTask(h, task, t);
    if (action === 'snooze' && isOpen(task)) void snoozeTask(h, task, t);
    clear('action');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per (task, action)
  }, [taskId, action, task]);

  const showFab = FAB_PATHS.includes(location.pathname) && !marking && !taskId;

  return (
    <>
      {showFab && (
        <button
          type="button"
          data-section="chores"
          onClick={() =>
            setParams((p) => {
              p.set('mark', '1');
              return p;
            })
          }
          disabled={!h.canWrite}
          className="pressable animate-pop fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-(--accent) px-5 font-semibold text-white shadow-lg shadow-black/15 hover:brightness-110 disabled:opacity-60 lg:bottom-8 lg:right-8"
        >
          <AlarmClockPlus className="h-5 w-5" aria-hidden />
          {t('tasks.mark')}
        </button>
      )}
      <AdhocTaskSheet h={h} open={marking} onClose={() => clear('mark')} />
      <TaskDetailSheet h={h} task={action ? null : task} onClose={() => clear('task', 'action')} />
    </>
  );
}

function TaskDetailSheet({ h, task, onClose }: { h: Household; task: AdhocTask | null; onClose: () => void }) {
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
