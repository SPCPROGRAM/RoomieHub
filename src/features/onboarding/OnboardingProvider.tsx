import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { TOUR_VERSION, tourOffer } from '@/domain/onboarding';
import { logError } from '@/lib/errorLog';
import { useApartment } from '@/providers/ApartmentProvider';
import { useAuth } from '@/providers/AuthProvider';
import { OnboardingContext } from './onboardingContext';

const Tour = lazy(() => import('./Tour'));

const seenKey = (userId: string) => `rh.tour.${userId}`;

/**
 * Quick guide (v0.7): opens by itself the first time someone uses RoomieHub or enters an apartment
 * they joined after seeing it; can be replayed from Ajustes (/?tour=1). Seen-state lives on the
 * server (profiles) and on this phone too, so a failed save never makes it pop up again.
 */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { repo, user, profile, refreshProfile } = useAuth();
  const { snapshot } = useApartment();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [seenHere, setSeenHere] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => setSeenHere(user ? localStorage.getItem(seenKey(user.id)) : null), [user]);

  const joinedAt = snapshot?.members.find((m) => m.user_id === user?.id)?.joined_at ?? null;
  const offer = tourOffer(profile, joinedAt, seenHere);

  useEffect(() => {
    if (offer === 'tour' && location.pathname === '/') setOpen(true);
  }, [offer, location.pathname]);

  // "Ver guía rápida otra vez" (Ajustes → Ayuda) links to /?tour=1
  useEffect(() => {
    if (params.get('tour') !== '1') return;
    setOpen(true);
    const next = new URLSearchParams(params);
    next.delete('tour');
    setParams(next, { replace: true });
  }, [params, setParams]);

  const markSeen = useCallback(async () => {
    if (!user) return;
    const at = new Date().toISOString();
    localStorage.setItem(seenKey(user.id), at);
    setSeenHere(at);
    try {
      await repo.updateProfile(user.id, { onboarding_completed_at: at, onboarding_version: TOUR_VERSION });
      await refreshProfile();
    } catch (e) {
      // offline or an older server: this phone remembers it anyway
      logError(e, 'onboarding');
    }
  }, [repo, user, refreshProfile]);

  const close = useCallback(() => {
    setOpen(false);
    void markSeen();
  }, [markSeen]);

  const start = useCallback(() => {
    if (location.pathname !== '/') void navigate('/');
    setOpen(true);
  }, [location.pathname, navigate]);

  const value = useMemo(() => ({ showCard: offer === 'card' && !open, offer: profile ? offer : undefined, start, dismiss: () => void markSeen() }), [offer, open, start, markSeen, profile]);

  return (
    <OnboardingContext.Provider value={value}>
      {children}
      {open && (
        // optional overlay: if it ever breaks, it closes instead of blocking the app
        <ErrorBoundary fallback={null} onError={close}>
          <Suspense fallback={null}>
            <Tour onClose={close} />
          </Suspense>
        </ErrorBoundary>
      )}
    </OnboardingContext.Provider>
  );
}
