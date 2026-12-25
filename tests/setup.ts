import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll } from 'vitest';

beforeAll(async () => {
  if (typeof window !== 'undefined') {
    const { i18nReady, loadAppLocale } = await import('@/i18n');
    await i18nReady;
    await Promise.all([loadAppLocale('es'), loadAppLocale('en')]);
  }
});

// jsdom lacks matchMedia; components read it for the theme and responsive layout.
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

afterEach(async () => {
  if (typeof window !== 'undefined') {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
    window.localStorage.clear();
  }
});

// With many jsdom files running in parallel, the first render of a page can take longer than
// Testing Library's default 1 s wait, which made findBy* fail at random. Give it more room.
if (typeof window !== 'undefined') {
  const { configure } = await import('@testing-library/react');
  configure({ asyncUtilTimeout: 10_000 }); // 5 s → 10 s in v0.7: the suite grew
}
