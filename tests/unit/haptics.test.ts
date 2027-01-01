import { afterEach, describe, expect, it, vi } from 'vitest';
import { haptic, hapticsEnabled, setHapticsEnabled } from '@/lib/haptics';

describe('vibration preference (v0.7)', () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('vibrates by default and stays quiet once turned off on this phone', () => {
    const vibrate = vi.fn();
    vi.stubGlobal('navigator', { ...navigator, vibrate });
    expect(hapticsEnabled()).toBe(true);
    haptic('success');
    expect(vibrate).toHaveBeenCalledTimes(1);
    setHapticsEnabled(false);
    expect(hapticsEnabled()).toBe(false);
    haptic('success');
    expect(vibrate).toHaveBeenCalledTimes(1);
    setHapticsEnabled(true);
    haptic('tap');
    expect(vibrate).toHaveBeenCalledTimes(2);
  });
});
