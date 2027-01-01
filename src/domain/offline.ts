import type { ISODateTime, Snapshot, UUID } from './types';

/**
 * Actions that may be saved on the phone without a connection and sent later: marking turns and
 * timed tasks, and ticking the shopping list. Money is never queued (it needs the server's OK).
 */
export type OfflineOp =
  | { kind: 'completeAssignment'; assignmentId: UUID; completedBy?: UUID }
  | { kind: 'uncompleteAssignment'; assignmentId: UUID }
  | { kind: 'completeAdhoc'; taskId: UUID }
  | { kind: 'setPurchased'; itemId: UUID; purchased: boolean };

export interface QueuedOp {
  id: string;
  /** When it was done on the phone (used as the time it happened). */
  at: ISODateTime;
  op: OfflineOp;
}

const targetOf = (op: OfflineOp) =>
  op.kind === 'completeAssignment' || op.kind === 'uncompleteAssignment' ? `assignment:${op.assignmentId}` : op.kind === 'completeAdhoc' ? `adhoc:${op.taskId}` : `shopping:${op.itemId}`;

const cancels = (a: OfflineOp, b: OfflineOp) =>
  (a.kind === 'completeAssignment' && b.kind === 'uncompleteAssignment') ||
  (a.kind === 'uncompleteAssignment' && b.kind === 'completeAssignment') ||
  (a.kind === 'setPurchased' && b.kind === 'setPurchased' && a.purchased !== b.purchased);

/** Add an action; one that undoes the previous queued action on the same thing removes both. */
export function enqueueOp(queue: readonly QueuedOp[], next: QueuedOp): QueuedOp[] {
  const target = targetOf(next.op);
  const lastIndex = queue.map((q) => targetOf(q.op)).lastIndexOf(target);
  const last = lastIndex >= 0 ? queue[lastIndex] : undefined;
  if (last && cancels(last.op, next.op)) return queue.filter((_, i) => i !== lastIndex);
  // the same action twice (double tap) counts once
  if (last && JSON.stringify(last.op) === JSON.stringify(next.op)) return [...queue];
  return [...queue, next];
}

/** The snapshot as it will look once the queued actions reach the server (optimistic view). */
export function applyQueued(snap: Snapshot, queue: readonly QueuedOp[], userId: UUID): Snapshot {
  if (queue.length === 0) return snap;
  let { assignments, completions, adhoc, shopping } = snap;
  for (const { id, at, op } of queue) {
    switch (op.kind) {
      case 'completeAssignment': {
        const a = assignments.find((x) => x.id === op.assignmentId);
        if (!a || a.status !== 'pending') break;
        assignments = assignments.map((x) => (x.id === a.id ? { ...x, status: 'done', completed_at: at } : x));
        completions = [...completions.filter((c) => c.assignment_id !== a.id), { id: `offline-${id}`, apartment_id: a.apartment_id, assignment_id: a.id, completed_by: op.completedBy ?? userId, completed_at: at, note: null }];
        break;
      }
      case 'uncompleteAssignment':
        assignments = assignments.map((x) => (x.id === op.assignmentId && x.status === 'done' ? { ...x, status: 'pending', completed_at: null } : x));
        completions = completions.filter((c) => c.assignment_id !== op.assignmentId);
        break;
      case 'completeAdhoc':
        adhoc = (adhoc ?? []).map((x) =>
          x.id === op.taskId && x.status !== 'done' && x.status !== 'cancelled' ? { ...x, status: 'done', done_at: at, done_by: userId, assignee_id: x.assignee_id ?? userId } : x,
        );
        break;
      case 'setPurchased':
        shopping = shopping.map((x) =>
          x.id === op.itemId ? { ...x, status: op.purchased ? 'purchased' : 'pending', purchased_by: op.purchased ? userId : null, purchased_at: op.purchased ? at : null } : x,
        );
        break;
    }
  }
  return { ...snap, assignments, completions, adhoc, shopping };
}

/** Errors worth retrying later (no connection); any other answer settles the action. */
export const isTransientError = (code: string) => code === 'network' || code === 'offline' || code === 'rate_limited';
