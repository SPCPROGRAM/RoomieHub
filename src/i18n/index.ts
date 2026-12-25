import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Locale } from '@/domain/types';
import es from './locales/es';

export const LANGUAGE_KEY = 'rh.lang';

export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === 'es' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language : 'es';
  return nav.toLowerCase().startsWith('en') ? 'en' : 'es';
}

/** BCP-47 tag used for number/date formatting. */
export function intlLocale(lang: string): string {
  return lang === 'en' ? 'en-US' : 'es-CO';
}

/** Spanish ships with the app (it is also the fallback); English is fetched only when used. */
const lazyLocales: BackendModule = {
  type: 'backend',
  init: () => undefined,
  read: (lng, _ns, done) => {
    if (lng !== 'en') return done(null, {});
    import('./locales/en').then(
      (m) => done(null, m.default),
      (e: Error) => done(e, null),
    );
  },
};

/** Resolves when the language in use is ready: render after it (main.tsx). */
export const i18nReady = i18n
  .use(lazyLocales)
  .use(initReactI18next)
  .init({
    resources: { es: { translation: es } },
    // Spanish is bundled; any other language goes through the backend above
    partialBundledLanguages: true,
    lng: detectLocale(),
    fallbackLng: 'es',
    interpolation: { escapeValue: false },
    returnNull: false,
  });

i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
});

export default i18n;
