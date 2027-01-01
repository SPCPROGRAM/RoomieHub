import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { CURRENT_RELEASE } from '@/config/changelog';
import { SEEN_VERSION_KEY, WhatsNewCard } from '@/features/about/WhatsNewCard';
import { OnboardingContext, type OnboardingState } from '@/features/onboarding/onboardingContext';

// a signed-in account (the demo never shows the notice)
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ mode: 'supabase' }) }));

const show = (offer: OnboardingState['offer']) => {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <OnboardingContext.Provider value={{ showCard: false, offer, start: () => undefined, dismiss: () => undefined }}>
            <WhatsNewCard />
          </OnboardingContext.Provider>
        ),
      },
      { path: '/about', element: <p>about</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return router;
};
const title = () => `RoomieHub se actualizó a la ${CURRENT_RELEASE.version}`;

describe('"RoomieHub se actualizó" notice (v0.7)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('es');
  });

  it('shows after an update, with the highlights, and goes to Novedades', async () => {
    localStorage.setItem(SEEN_VERSION_KEY, '0.0.1');
    const router = show(null);
    expect(screen.getByText(title())).toBeInTheDocument();
    expect(screen.getByText(CURRENT_RELEASE.changes.es[0]!)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver novedades' }));
    expect(router.state.location.pathname).toBe('/about');
    expect(router.state.location.hash).toBe('#novedades');
    expect(localStorage.getItem(SEEN_VERSION_KEY)).toBe(CURRENT_RELEASE.version);
  });

  it('closing it saves the version, so it does not come back', async () => {
    show('card'); // came from 0.6: no version stored yet
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar aviso de novedades' }));
    expect(screen.queryByText(title())).not.toBeInTheDocument();
    expect(localStorage.getItem(SEEN_VERSION_KEY)).toBe(CURRENT_RELEASE.version);
  });

  it('someone brand new gets the guide instead, and the version is stored silently', () => {
    show('tour');
    expect(screen.queryByText(title())).not.toBeInTheDocument();
    expect(localStorage.getItem(SEEN_VERSION_KEY)).toBe(CURRENT_RELEASE.version);
  });

  it('waits for the profile before deciding', () => {
    show(undefined);
    expect(screen.queryByText(title())).not.toBeInTheDocument();
    expect(localStorage.getItem(SEEN_VERSION_KEY)).toBeNull();
  });
});
