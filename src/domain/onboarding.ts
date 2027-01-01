import type { ISODateTime } from './types';

/** Bump when the guide changes enough to be worth showing again (big releases use «Novedades»). */
export const TOUR_VERSION = 1;

export type TourStepId = 'welcome' | 'turns' | 'mark' | 'calendar' | 'modules' | 'admin' | 'notify';

/**
 * The steps of the quick guide for this person (4 to 6): what is switched on in the apartment and
 * the person's role decide. Admins get one step that also covers inviting and the modules.
 */
export function tourSteps(o: { finances: boolean; shopping: boolean; isAdmin: boolean }): TourStepId[] {
  const steps: TourStepId[] = ['welcome', 'turns', 'mark', 'calendar'];
  if (o.isAdmin) steps.push('admin');
  else if (o.finances || o.shopping) steps.push('modules');
  steps.push('notify');
  return steps;
}

export interface OnboardingState {
  onboarding_completed_at?: ISODateTime | null;
  onboarding_version?: number | null;
}

/**
 * What to offer when the app opens:
 * - 'tour': the full guide (first time ever, or first time in an apartment joined after seeing it);
 * - 'card': people who used RoomieHub before the guide existed get a dismissible card instead;
 * - null: nothing. A server without the new columns (field absent) also means nothing.
 */
export function tourOffer(profile: OnboardingState | null, joinedAt: ISODateTime | null, seenOnDevice: ISODateTime | null = null): 'tour' | 'card' | null {
  if (!profile || !('onboarding_version' in profile)) return null;
  const done = latest(profile.onboarding_completed_at ?? null, seenOnDevice);
  if (!done) return profile.onboarding_version === 0 ? 'card' : 'tour';
  return joinedAt && ms(joinedAt) > ms(done) ? 'tour' : null;
}

// server and device write times in different ISO styles (+00:00 vs Z): compare instants, not text
const ms = (iso: ISODateTime) => Date.parse(iso);
const latest = (a: ISODateTime | null, b: ISODateTime | null) => (a && b ? (ms(a) > ms(b) ? a : b) : (a ?? b));
