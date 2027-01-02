import { lazy, Suspense, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { isOpen } from '@/domain/adhoc';
import { useHousehold } from '@/hooks/useHousehold';
import { useApartment } from '@/providers/ApartmentProvider';
import { useToast } from '@/providers/ToastProvider';
import { completeTask, snoozeTask, tasksOf } from './taskActions';

// the form and the detail are loaded the first time they open (they carry forms and photos)
const AdhocTaskSheet = lazy(() => import('./AdhocTaskSheet').then((m) => ({ default: m.AdhocTaskSheet })));
const TaskDetailSheet = lazy(() => import('./TaskDetailSheet').then((m) => ({ default: m.TaskDetailSheet })));

/**
 * Tasks with an exact time, app-wide: the quick-add form (?mark=1), the task detail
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

  return (
    <Suspense fallback={null}>
      {marking && <AdhocTaskSheet h={h} open onClose={() => clear('mark')} />}
      {task && !action && <TaskDetailSheet h={h} task={task} onClose={() => clear('task', 'action')} />}
    </Suspense>
  );
}
