# RoomieHub: quality measurements

## Lighthouse (v0.7, 2026-12-21)

How the measurement was taken:
- Lighthouse 12 on `/login`.
- Production build: demo **off**, real public configuration, served with `vite preview` (gzip).
- "mobile" uses Lighthouse's emulation: 4× slower CPU and slow 4G.
- Median of 2–3 runs.

| | Performance | Accessibility | Best Practices | SEO |
|---|---|---|---|---|
| Target | ≥ 90 | ≥ 95 | ≥ 95 | ≥ 90 |
| **Mobile** | **82** ⚠️ | 100 ✅ | 100 ✅ | 100 ✅ |
| **Desktop** | 99 ✅ | 100 ✅ | 100 ✅ | 100 ✅ |

Mobile metrics:
- FCP 2.8 s;
- LCP 3.9 s;
- TBT ≈ 100 ms;
- CLS 0.

Desktop metrics:
- FCP 0.7 s;
- LCP 0.9 s;
- TBT 0 ms;
- CLS 0.

### Why mobile Performance is not at 90 yet (diagnosis)

- **LCP** is the "Inicia sesión" heading. It belongs to the login screen, which is loaded on demand. Before it can paint, the phone needs:
  1. the first wave (the files `index.html` preloads, ~165 KB gzip: React, router, i18n, app);
  2. **then** a second wave that is only discovered when the first one runs:
     - `LoginPage`;
     - `forms` (react-hook-form + zod, 37 KB);
     - `supabase` (55 KB).
- Over slow 4G those two waves in a row cost about 1 s.
- TBT and CLS are already fine (≈ 100 ms and 0). What's left is network, not the processor.

### What was already done in 0.7

- **First load cut from 286 to ~165 KB** (Phase 4).
- **Launch screen inside the HTML:** no extra download, so it paints as soon as the page arrives.
- **Font:**
  - preloaded;
  - `font-display: swap`;
  - only 2 subsets.
- **"Funciona sin conexión" message:** no longer appears on the sign-in screens. It was the last, and largest, thing to paint (it used to be the LCP).
- **`robots.txt` added:** SEO went from 91 to 100.

### Options to reach 90 (pending decision)

1. Preload (`modulepreload`) the `supabase` chunk from `index.html`.
   - Every visit with an account needs it anyway.
   - It comes into the first wave and the size budget has to be raised by 55 KB.
2. Replace react-hook-form + zod **only on the login screen** with a plain form (−37 KB on that path).
3. Make `LoginPage` + `AuthLayout` part of the first load: ~4 KB, which removes one wave for new visitors.

Measure again after each one with the same command:

```bash
VITE_ENABLE_DEMO=false npm run build && npx vite preview --port 4174
npx lighthouse http://localhost:4174/login --only-categories=performance,accessibility,best-practices,seo
```

## Automated checks on every change

| What | Where |
|---|---|
| Typecheck, lint, unit, component and database tests | `npm run typecheck`, `npm run lint`, `npm test` (CI) |
| Size of the first load (≤ 175 KB gzip) | `npm run size` (CI) |
| End-to-end flows on Android and desktop | `npm run test:e2e` |
| Accessibility with axe (AA contrast, names) on every screen | `e2e/a11y.spec.ts` |
| Touch targets ≥ 44 px on a phone (10 screens) | `e2e/targets.spec.ts` |
| Screenshots against references (light/dark × phone/desktop) | `e2e/visual.spec.ts` (Windows only) |
