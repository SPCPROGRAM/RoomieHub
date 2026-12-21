import type { TFunction } from 'i18next';
import { isFavor, snoozedTime, type AdhocDisplay } from '@/domain/adhoc';
import type { AdhocTask } from '@/domain/types';
import type { Household } from '@/hooks/useHousehold';
import { haptic } from '@/lib/haptics';

// What the task buttons do. Shared by the rows, the detail sheet and the push-notification
// links (?task=<id>&action=done|snooze), so every entry point behaves the same.

export function completeTask(h: Household, task: AdhocTask, t: TFunction) {
  const preview = { ...task, status: 'done' as const, done_by: h.userId };
  const turn = h.snap.assignments.find((a) => a.id === task.linked_assignment_id);
  const success = isFavor(preview, h.snap.assignments) ? t('tasks.completedFavor', { name: h.fullNameOf(turn?.assignee_id).replace(/\s*\(.*\)$/, '') }) : t('tasks.completed');
  haptic('success');
  return h.mark({ kind: 'completeAdhoc', taskId: task.id }, { success });
}

export function snoozeTask(h: Household, task: AdhocTask, t: TFunction) {
  return h.run((repo) => repo.updateAdhocTask(task.id, { scheduled_at: snoozedTime(task), status: 'planned' }), { success: t('tasks.snoozed') });
}

export function startTask(h: Household, task: AdhocTask, t: TFunction) {
  return h.run((repo) => repo.updateAdhocTask(task.id, { status: 'in_progress', assignee_id: task.assignee_id ?? h.userId }), { success: t('tasks.started') });
}

export function takeTask(h: Household, task: AdhocTask, t: TFunction) {
  return h.run((repo) => repo.updateAdhocTask(task.id, { assignee_id: h.userId }), { success: t('tasks.taken') });
}

export function setTaskStatus(h: Household, task: AdhocTask, status: 'cancelled' | 'not_done' | 'planned', t: TFunction) {
  const success = status === 'cancelled' ? t('tasks.cancelled') : status === 'not_done' ? t('tasks.notDoneSaved') : t('tasks.reopened');
  return h.run((repo) => repo.updateAdhocTask(task.id, { status }), { success });
}

export function deleteTask(h: Household, task: AdhocTask, t: TFunction) {
  return h.run((repo) => repo.deleteAdhocTask(task.id), { success: t('tasks.deleted') });
}

/** Who may delete a task: its author or the admin (the database enforces the same rule). */
export const canDeleteTask = (h: Household, task: AdhocTask) => task.created_by === h.userId || h.isAdmin;

export const tasksOf = (h: Household) => h.snap.adhoc ?? [];
export const timezoneOf = (h: Household) => h.snap.apartment.timezone || 'America/Bogota';

export const STATUS_TONE: Record<AdhocDisplay, string> = {
  planned: 'bg-sunken text-muted',
  due: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200',
  unconfirmed: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200',
  in_progress: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200',
  done: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200',
  cancelled: 'bg-sunken text-subtle line-through',
  not_done: 'bg-sunken text-subtle',
};
