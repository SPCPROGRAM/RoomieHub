import { isTransientError, type QueuedOp } from '@/domain/offline';
import { logError } from '@/lib/errorLog';
import type { OfflineOp } from '@/domain/offline';
import type { ISODateTime, UUID } from '@/domain/types';
import { toErrorCode } from './errors';
import type { Repository } from './repository';
import { deviceStore, type KeyValueStore } from './snapshotCache';

const PREFIX = 'rh.queue.';
/** Someone did it first: dropping it is normal, not worth logging. */
const isExpectedDrop = (code: string) => code === 'duplicate' || code === 'not_pending';
const keyOf = (userId: UUID, apartmentId: UUID) => `${PREFIX}${userId}.${apartmentId}`;

/** Actions saved on this phone while offline, per person and apartment (IndexedDB). */
export function createQueueStore(store: KeyValueStore = deviceStore) {
  return {
    async load(userId: UUID, apartmentId: UUID): Promise<QueuedOp[]> {
      try {
        const raw = await store.get(keyOf(userId, apartmentId));
        return raw ? (JSON.parse(raw) as QueuedOp[]) : [];
      } catch {
        return [];
      }
    },
    async save(userId: UUID, apartmentId: UUID, queue: readonly QueuedOp[]) {
      try {
        await store.set(keyOf(userId, apartmentId), JSON.stringify(queue));
      } catch {
        // storage unavailable: the queue lives in memory until the app closes
      }
    },
    clear: () => store.clear(PREFIX).catch(() => undefined),
  };
}

export const queueStore = createQueueStore();

/** Send one action; `at` (when it happened on the phone) is kept where the server allows it, null = now. */
export async function sendOp(repo: Repository, apartmentId: UUID, userId: UUID, op: OfflineOp, at: ISODateTime | null): Promise<void> {
  switch (op.kind) {
    case 'completeAssignment':
      return repo.completeAssignment(apartmentId, op.assignmentId, null, op.completedBy);
    case 'uncompleteAssignment':
      return repo.uncompleteAssignment(op.assignmentId);
    case 'completeAdhoc':
      return repo.completeAdhocTask(op.taskId, at);
    case 'setPurchased':
      return repo.setPurchased({ id: op.itemId }, op.purchased, userId);
  }
}

export const sendQueued = (repo: Repository, apartmentId: UUID, userId: UUID, q: QueuedOp) => sendOp(repo, apartmentId, userId, q.op, q.at);

/**
 * Send the queue in order. A connection problem stops and keeps the rest for later; any other
 * answer (someone did it first, it no longer exists…) drops that action so the queue never gets stuck.
 */
export async function flushQueue(repo: Repository, apartmentId: UUID, userId: UUID, queue: readonly QueuedOp[]): Promise<{ sent: number; dropped: number; left: QueuedOp[] }> {
  let sent = 0;
  let dropped = 0;
  for (let i = 0; i < queue.length; i++) {
    try {
      await sendQueued(repo, apartmentId, userId, queue[i]!);
      sent++;
    } catch (e) {
      if (isTransientError(toErrorCode(e))) return { sent, dropped, left: queue.slice(i) };
      // the server settled it otherwise; noted locally in case it was not expected
      if (!isExpectedDrop(toErrorCode(e))) logError(e, 'offline-queue');
      dropped++;
    }
  }
  return { sent, dropped, left: [] };
}
