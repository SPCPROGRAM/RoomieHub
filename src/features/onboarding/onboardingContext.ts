import { createContext, useContext } from 'react';

export interface OnboardingState {
  /** People who used RoomieHub before the guide: a dismissible card on the home screen. */
  showCard: boolean;
  start: () => void;
  dismiss: () => void;
}

export const OnboardingContext = createContext<OnboardingState>({ showCard: false, start: () => undefined, dismiss: () => undefined });
export const useOnboarding = () => useContext(OnboardingContext);
