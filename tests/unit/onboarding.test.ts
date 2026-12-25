import { describe, expect, it } from 'vitest';
import { tourOffer, tourSteps } from '@/domain/onboarding';

describe('quick guide (v0.7)', () => {
  it('adapts the steps to the modules and the role (4 to 6)', () => {
    expect(tourSteps({ finances: false, shopping: false, isAdmin: false })).toEqual(['welcome', 'turns', 'mark', 'calendar', 'notify']);
    expect(tourSteps({ finances: true, shopping: false, isAdmin: false })).toContain('modules');
    expect(tourSteps({ finances: true, shopping: true, isAdmin: true })).toEqual(['welcome', 'turns', 'mark', 'calendar', 'admin', 'notify']);
    for (const f of [true, false]) for (const s of [true, false]) for (const a of [true, false]) {
      const n = tourSteps({ finances: f, shopping: s, isAdmin: a }).length;
      expect(n).toBeGreaterThanOrEqual(4);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('opens for new people, offers a card to earlier ones, and returns for a newer apartment', () => {
    const joined = '2026-12-01T10:00:00+00:00';
    expect(tourOffer({ onboarding_version: null, onboarding_completed_at: null }, joined)).toBe('tour');
    expect(tourOffer({ onboarding_version: 0, onboarding_completed_at: null }, joined)).toBe('card');
    const done = { onboarding_version: 1, onboarding_completed_at: '2026-12-05T10:00:00+00:00' };
    expect(tourOffer(done, joined)).toBeNull();
    expect(tourOffer(done, '2026-12-06T08:00:00.000Z')).toBe('tour');
    // seen on this phone (save failed) counts too, whatever the ISO style
    expect(tourOffer({ onboarding_version: null, onboarding_completed_at: null }, joined, '2026-12-02T00:00:00.000Z')).toBeNull();
    // an older server without the columns, or no profile yet: nothing
    expect(tourOffer({}, joined)).toBeNull();
    expect(tourOffer(null, joined)).toBeNull();
  });
});
