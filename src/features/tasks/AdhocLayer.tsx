import { lazy, Suspense, useEffect, useRef } from 'react';
import { AlarmClockPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router';
import { isOpen } from '@/domain/adhoc';
import { useHousehold } from '@/hooks/useHousehold';
import { useApartment } from '@/providers/ApartmentProvider';
import { useToast } from '@/providers/ToastProvider';
import { completeTask, snoozeTask, tasksOf } from './taskActions';

// the form and the detail are loaded the first time they open (they carry forms and photos)
const AdhocTaskSheet = lazy(() => import('./AdhocTaskSheet').then((m) => ({ default: m.AdhocTaskSheet })));
const TaskDetailSheet = lazy(() => import('./TaskDetailSheet').then((m) => ({ default: m.TaskDetailSheet })));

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
          data-tour="mark"
          onClick={() =>
            setParams((p) => {
              p.set('mark', '1');
              return p;
            })
          }
          disabled={!h.canWrite}
          className="pressable animate-pop fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-brand-600 px-5 font-semibold text-white shadow-float hover:bg-brand-700 active:bg-brand-800 disabled:opacity-60 dark:bg-brand-400 dark:text-brand-950 dark:hover:bg-brand-300 lg:bottom-8 lg:right-8"
        >
          <AlarmClockPlus className="h-5 w-5" aria-hidden />
          {t('tasks.mark')}
        </button>
      )}
      <Suspense fallback={null}>
        {marking && <AdhocTaskSheet h={h} open onClose={() => clear('mark')} />}
        {task && !action && <TaskDetailSheet h={h} task={task} onClose={() => clear('task', 'action')} />}
      </Suspense>
    </>
  );
}
