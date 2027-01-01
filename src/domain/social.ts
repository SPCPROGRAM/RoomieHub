import { REACTION_EMOJIS, type Comment, type CommentEntity, type Reaction, type ReactionEmoji, type UUID } from './types';

export const COMMENT_MAX = 500;

/** Comments on one turn, report or task, oldest first. */
export function commentsOn(comments: readonly Comment[] | undefined, entity: CommentEntity, id: UUID): Comment[] {
  return (comments ?? []).filter((c) => c.entity_type === entity && c.entity_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** How many comments each entity of a kind has (for row badges). */
export function commentCounts(comments: readonly Comment[] | undefined, entity: CommentEntity): Map<UUID, number> {
  const counts = new Map<UUID, number>();
  for (const c of comments ?? []) if (c.entity_type === entity) counts.set(c.entity_id, (counts.get(c.entity_id) ?? 0) + 1);
  return counts;
}

export interface ReactionCount {
  emoji: ReactionEmoji;
  count: number;
  mine: boolean;
  /** Who reacted, in reaction order. */
  userIds: UUID[];
}

/** Every allowed emoji with its count (zero included, fixed order) and whether I used it. */
export function reactionSummary(reactions: readonly Reaction[] | undefined, entity: CommentEntity, id: UUID, me: UUID): ReactionCount[] {
  const mine = (reactions ?? []).filter((r) => r.entity_type === entity && r.entity_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  return REACTION_EMOJIS.map((emoji) => {
    const of = mine.filter((r) => r.emoji === emoji);
    return { emoji, count: of.length, mine: of.some((r) => r.user_id === me), userIds: of.map((r) => r.user_id) };
  });
}

/** Steps of a chore's checklist that are done in this turn, ignoring indexes that no longer exist. */
export function checklistProgress(steps: readonly string[] | undefined, done: readonly number[] | undefined): { done: number; total: number } {
  const total = steps?.length ?? 0;
  const set = new Set((done ?? []).filter((i) => i >= 0 && i < total));
  return { done: set.size, total };
}

/** Clean a checklist typed by hand: trimmed, no empty steps, at most 12 of up to 80 characters. */
export function normalizeChecklist(lines: readonly string[]): string[] {
  return lines
    .map((l) => l.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 12);
}
