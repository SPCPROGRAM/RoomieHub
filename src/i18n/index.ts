import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Locale } from '@/domain/types';
import esCore from './locales/esCore';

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

const loadedCore = new Set<Locale>(['es']);
const loadedApp = new Set<Locale>();
const pendingApp = new Map<Locale, Promise<void>>();
let appRequested = false;

const normalizeLang = (lng?: string): Locale => (lng?.startsWith('en') ? 'en' : 'es');

/** True once the authenticated household strings for `lng` are merged into i18next. */
export function hasAppLocale(lng?: string): boolean {
  const lang = normalizeLang(lng ?? i18n.language);
  return loadedCore.has(lang) && loadedApp.has(lang);
}

/**
 * Load the authenticated app strings (`es.ts` or `en.ts`) on demand, keeping the initial `/login`
 * download light (v0.8). Idempotent and safe to call in parallel with data loading.
 */
export function loadAppLocale(lng?: string): Promise<void> {
  appRequested = true;
  const lang = normalizeLang(lng ?? i18n.language);
  if (hasAppLocale(lang)) return Promise.resolve();
  const existing = pendingApp.get(lang);
  if (existing) return existing;
  const task = (
    lang === 'en'
      ? Promise.all([loadedCore.has('en') ? Promise.resolve(null) : import('./locales/enCore'), import('./locales/en')]).then(([core, app]) => {
          if (core) {
            i18n.addResourceBundle('en', 'translation', core.default, true, true);
            loadedCore.add('en');
          }
          i18n.addResourceBundle('en', 'translation', app.default, true, true);
          loadedApp.add('en');
        })
      : import('./locales/es').then((m) => {
          i18n.addResourceBundle('es', 'translation', m.default, true, true);
          loadedApp.add('es');
        })
  ).finally(() => {
    pendingApp.delete(lang);
  });
  pendingApp.set(lang, task);
  return task;
}

/** Only Spanish core strings ship with the initial bundle; English core and app bundles load on demand. */
const lazyLocales: BackendModule = {
  type: 'backend',
  init: () => undefined,
  read: (lng, _ns, done) => {
    if (lng !== 'en') return done(null, {});
    Promise.all([import('./locales/enCore'), appRequested ? import('./locales/en') : Promise.resolve(null)]).then(
      ([core, app]) => {
        loadedCore.add('en');
        if (app) {
          loadedApp.add('en');
          done(null, { ...core.default, ...app.default });
        } else {
          done(null, core.default);
        }
      },
      (e: Error) => done(e, null),
    );
  },
};

/** Resolves when the language in use is ready: render after it (main.tsx). */
export const i18nReady = i18n
  .use(lazyLocales)
  .use(initReactI18next)
  .init({
    resources: { es: { translation: esCore } },
    // Spanish core is bundled; English and household sections load on demand
    partialBundledLanguages: true,
    lng: detectLocale(),
    fallbackLng: 'es',
    interpolation: { escapeValue: false },
    returnNull: false,
  });

i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
  if (appRequested) void loadAppLocale(lng);
});

export default i18n;
