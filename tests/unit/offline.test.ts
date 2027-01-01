import { describe, expect, it, vi } from 'vitest';
import { applyQueued, enqueueOp, isTransientError, type QueuedOp } from '@/domain/offline';
import type { Snapshot } from '@/domain/types';
import { AppError } from '@/services/errors';
import { createQueueStore, flushQueue } from '@/services/offlineQueue';
import type { Repository } from '@/services/repository';
import type { KeyValueStore } from '@/services/snapshotCache';

const at = '2026-12-20T15:00:00.000Z';
const q = (id: string, op: QueuedOp['op']): QueuedOp => ({ id, at, op });

describe('offline queue (v0.7)', () => {
  it('undoing a queued action removes both; a double tap counts once', () => {
    let queue = enqueueOp([], q('1', { kind: 'completeAssignment', assignmentId: 'a1' }));
    queue = enqueueOp(queue, q('2', { kind: 'completeAssignment', assignmentId: 'a1' }));
    expect(queue).toHaveLength(1);
    queue = enqueueOp(queue, q('3', { kind: 'setPurchased', itemId: 's1', purchased: true }));
    queue = enqueueOp(queue, q('4', { kind: 'uncompleteAssignment', assignmentId: 'a1' }));
    expect(queue.map((x) => x.id)).toEqual(['3']);
    queue = enqueueOp(queue, q('5', { kind: 'setPurchased', itemId: 's1', purchased: false }));
    expect(queue).toEqual([]);
  });

  it('shows queued actions on the snapshot before the server confirms', () => {
    const snap = {
      assignments: [{ id: 'a1', apartment_id: 'apt', status: 'pending', completed_at: null }],
      completions: [],
      adhoc: [{ id: 't1', status: 'planned', assignee_id: null, done_at: null, done_by: null }],
      shopping: [{ id: 's1', status: 'pending', purchased_by: null, purchased_at: null }],
    } as unknown as Snapshot;
    const view = applyQueued(
      snap,
      [q('1', { kind: 'completeAssignment', assignmentId: 'a1' }), q('2', { kind: 'completeAdhoc', taskId: 't1' }), q('3', { kind: 'setPurchased', itemId: 's1', purchased: true })],
      'me',
    );
    expect(view.assignments[0]).toMatchObject({ status: 'done', completed_at: at });
    expect(view.completions[0]).toMatchObject({ assignment_id: 'a1', completed_by: 'me' });
    expect(view.adhoc![0]).toMatchObject({ status: 'done', done_by: 'me', assignee_id: 'me' });
    expect(view.shopping[0]).toMatchObject({ status: 'purchased', purchased_by: 'me' });
    expect(applyQueued(snap, [], 'me')).toBe(snap);
  });

  it('sends in order, keeps the rest on a connection error and drops what the server refused', async () => {
    const calls: string[] = [];
    const repo = {
      completeAssignment: vi.fn(async (_apt: string, id: string) => {
        calls.push(id);
        if (id === 'gone') throw new AppError('not_pending');
        if (id === 'net') throw new AppError('network');
      }),
      completeAdhocTask: vi.fn(async () => undefined),
    } as unknown as Repository;
    const queue = [
      q('1', { kind: 'completeAssignment', assignmentId: 'ok' }),
      q('2', { kind: 'completeAssignment', assignmentId: 'gone' }),
      q('3', { kind: 'completeAssignment', assignmentId: 'net' }),
      q('4', { kind: 'completeAdhoc', taskId: 't1' }),
    ];
    const result = await flushQueue(repo, 'apt', 'me', queue);
    expect(calls).toEqual(['ok', 'gone', 'net']);
    expect(result).toMatchObject({ sent: 1, dropped: 1 });
    expect(result.left.map((x) => x.id)).toEqual(['3', '4']);
    // the time it was done on the phone is kept for timed tasks
    await flushQueue(repo, 'apt', 'me', [queue[3]!]);
    expect(repo.completeAdhocTask).toHaveBeenCalledWith('t1', at);
    expect(isTransientError('network')).toBe(true);
    expect(isTransientError('forbidden')).toBe(false);
  });

  it('is saved per person and apartment on the phone', async () => {
    const data = new Map<string, string>();
    const store: KeyValueStore = {
      get: async (k) => data.get(k),
      set: async (k, v) => void data.set(k, v),
      clear: async (prefix) => [...data.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => data.delete(k)),
    };
    const qs = createQueueStore(store);
    await qs.save('u1', 'apt', [q('1', { kind: 'completeAdhoc', taskId: 't1' })]);
    expect(await qs.load('u1', 'apt')).toHaveLength(1);
    expect(await qs.load('u2', 'apt')).toEqual([]);
    await qs.clear();
    expect(await qs.load('u1', 'apt')).toEqual([]);
  });
});
