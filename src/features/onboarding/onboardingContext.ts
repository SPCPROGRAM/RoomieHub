import { createContext, useContext } from 'react';

export interface OnboardingState {
  /** People who used RoomieHub before the guide: a dismissible card on the home screen. */
  showCard: boolean;
  /** What the guide offers this person; undefined while their profile is still loading. */
  offer: 'tour' | 'card' | null | undefined;
  start: () => void;
  dismiss: () => void;
}

export const OnboardingContext = createContext<OnboardingState>({ showCard: false, offer: undefined, start: () => undefined, dismiss: () => undefined });
export const useOnboarding = () => useContext(OnboardingContext);
