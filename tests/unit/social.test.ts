import { describe, expect, it } from 'vitest';
import { checklistProgress, commentCounts, commentsOn, normalizeChecklist, reactionSummary } from '@/domain/social';
import type { Comment, Reaction } from '@/domain/types';

const c = (id: string, entity_id: string, created_at: string, entity_type: Comment['entity_type'] = 'assignment'): Comment => ({
  id,
  apartment_id: 'apt',
  entity_type,
  entity_id,
  author_id: 'u1',
  body: id,
  created_at,
});
const r = (user_id: string, emoji: Reaction['emoji'], created_at = '2026-12-20T10:00:00Z', entity_id = 't1'): Reaction => ({
  apartment_id: 'apt',
  entity_type: 'assignment',
  entity_id,
  user_id,
  emoji,
  created_at,
});

describe('comments', () => {
  it('lists the comments of one thing, oldest first, and counts them per thing', () => {
    const list = [c('b', 't1', '2026-12-20T11:00:00Z'), c('a', 't1', '2026-12-20T10:00:00Z'), c('x', 't2', '2026-12-20T09:00:00Z'), c('r', 't1', '2026-12-20T09:00:00Z', 'report')];
    expect(commentsOn(list, 'assignment', 't1').map((x) => x.id)).toEqual(['a', 'b']);
    expect(commentCounts(list, 'assignment')).toEqual(new Map([['t1', 2], ['t2', 1]]));
    expect(commentsOn(undefined, 'assignment', 't1')).toEqual([]);
  });
});

describe('reactions', () => {
  it('gives every emoji in a fixed order with its count, who and whether I used it', () => {
    const sum = reactionSummary([r('u2', '🙏', '2026-12-20T11:00:00Z'), r('me', '🙏', '2026-12-20T10:00:00Z'), r('u2', '🎉'), r('u3', '👍', undefined, 'other')], 'assignment', 't1', 'me');
    expect(sum.map((s) => s.emoji)).toEqual(['👍', '🙏', '🎉', '😅', '❤️']);
    expect(sum[0]).toMatchObject({ count: 0, mine: false });
    expect(sum[1]).toEqual({ emoji: '🙏', count: 2, mine: true, userIds: ['me', 'u2'] });
    expect(sum[2]).toMatchObject({ count: 1, mine: false });
  });
});

describe('checklist', () => {
  it('counts done steps that still exist', () => {
    expect(checklistProgress(['a', 'b', 'c'], [0, 2, 5])).toEqual({ done: 2, total: 3 });
    expect(checklistProgress(undefined, [0])).toEqual({ done: 0, total: 0 });
  });

  it('cleans steps typed one per line', () => {
    expect(normalizeChecklist(['  Barrer ', '', '   ', 'Trapear'])).toEqual(['Barrer', 'Trapear']);
    expect(normalizeChecklist(Array.from({ length: 20 }, (_, i) => `Paso ${i}`))).toHaveLength(12);
    expect(normalizeChecklist(['x'.repeat(100)])[0]).toHaveLength(80);
  });
});
