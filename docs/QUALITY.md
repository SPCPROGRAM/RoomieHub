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
| **Mobile** | **82** ⚠️ (accepted for 0.7, see below) | 100 ✅ | 100 ✅ | 100 ✅ |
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

### Decision: mobile stays at 82 for 0.7 (pending for after 0.7)

Sebastián chose to ship 0.7 with mobile Performance at **82** (2026-12-21). Everything else meets the target.
**The size budget stays at 175 KB gzip**: it must not be raised again to win this score.

The two options to look at after 0.7:

1. **Preload Supabase in the first download** (`modulepreload` of the `supabase` chunk from `index.html`).
   - Why it helps: the second wave disappears for the sign-in screen. Every visit with an account needs Supabase anyway, so nothing is downloaded "for nothing".
   - Cost: the first download goes from ~166 KB to ~221 KB gzip. That is over the 175 KB budget, so it is **not allowed** while the budget stays where it is.
   - Most likely to reach 90.
2. **A lighter sign-in form**: replace react-hook-form + zod **only on the login screen** with a plain form and the same checks.
   - Why it helps: about 37 KB less on that path, so the second wave is much shorter.
   - Cost: none on the budget (it stays at 175 KB). The sign-in form is written twice (keep the same rules and messages; tests cover it).
   - Probably not enough on its own to reach 90; worth measuring.

A smaller extra idea: make `LoginPage` + `AuthLayout` part of the first load (~4 KB) to remove one wave for new visitors.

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
