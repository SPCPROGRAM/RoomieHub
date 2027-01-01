import type { ChoreFrequency } from './types';

/** The typical chores offered when creating a new apartment (v0.7), so nobody starts from zero. */
export type StarterChoreKey = 'kitchen' | 'bathrooms' | 'trash';

export const STARTER_CHORES: readonly StarterChoreKey[] = ['kitchen', 'bathrooms', 'trash'];

/** What createChore needs (a subset of ChoreInput). */
export interface StarterChore {
  title: string;
  description: string;
  category_id: null;
  frequency: ChoreFrequency;
  due_weekday: number;
  effort: number;
  rotation_mode: 'weekly';
  rotation_offset: number;
}

const SCHEDULE: Record<StarterChoreKey, Pick<StarterChore, 'frequency' | 'due_weekday' | 'effort'>> = {
  // weekly turn: the same person keeps the kitchen tidy all week, then it passes on
  kitchen: { frequency: 'weekly', due_weekday: 7, effort: 3 },
  bathrooms: { frequency: 'weekly', due_weekday: 6, effort: 4 },
  // twice a week (Wednesday and Sunday)
  trash: { frequency: 'twice_weekly', due_weekday: 7, effort: 1 },
};

/**
 * The chores to create, in a fixed order, with the texts already translated. Each one gets the
 * next rotation offset, so with more roomies they don't all start with the same person.
 */
export function starterChoreInputs(keys: readonly StarterChoreKey[], text: (key: StarterChoreKey) => { title: string; description: string }): StarterChore[] {
  return STARTER_CHORES.filter((k) => keys.includes(k)).map((k, i) => ({
    ...text(k),
    ...SCHEDULE[k],
    category_id: null,
    rotation_mode: 'weekly' as const,
    rotation_offset: i,
  }));
}
