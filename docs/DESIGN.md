# RoomieHub: design system (v0.7)

This file covers what a screen must follow so it looks like the rest of the app. The tokens live in
`src/index.css` (`@theme` and `:root` / `.dark`). Use the token names, not loose values:
`bg-surface`, not `bg-white`, and `text-md`, not `text-[15px]`.

## Color

| Token | Use | Light | Dark |
|---|---|---|---|
| `canvas` | page background, status bar (`theme-color`) | `#f6f6f3` | `#0d1312` |
| `surface` / `elevated` | cards / menus and sheets | `#ffffff` | `#151d1c` / `#1b2523` |
| `sunken` | tracks, hover, chips | `#efefea` | `#101716` |
| `line` | borders and dividers | `#e4e4de` | `#263230` |
| `ink` / `muted` / `subtle` | main text / secondary / tertiary (all AA) | `#17201e` / `#5d6865` / `#687370` | `#e9efed` / `#a3b0ad` / `#8a9693` |
| `brand-*` | the primary button and focus (teal) | `brand-600` | `brand-400` |

- **Section colors** (`[data-section]` → `--accent`, `--accent-soft`, `--accent-ink`, `--accent-glow`):
  - Each section has its own: Inicio teal, Tareas indigo, Calendario sky, Daños orange, Tablero amber, Estadísticas violet, Finanzas emerald, Mercado pink.
  - They are used for the icon in the header, the active navigation item, card icons and the empty state.
  - **The primary button is always brand teal**, in every section.
- **States** use emerald (done, owed to you), rose (error, you owe, delete), amber (warning, pending) and sky (information).
  - Never use color alone: always add text or an icon.
- **Charts** use the Okabe–Ito palette, which works for every common kind of color blindness and gives ≥ 3:1 contrast on the card:
  - series A: `#0072B2` (light) / `#56B4E9` (dark);
  - series B: `#D55E00` (light) / `#E69F00` (dark).

## Typography

- **Inter, variable** (weights 100–900), self-hosted in `public/fonts/`:
  - only the Latin and extended-Latin subsets, ~130 KB, with the SIL OFL license;
  - the Latin subset is preloaded and the service worker keeps it for offline use.
- `font-display: swap`: text never stays invisible while the font loads.

| Class | Size / line height | Where |
|---|---|---|
| `text-2xs` | 11 / 16 px | badges, chart axes, labels in the bottom navigation |
| `text-xs` | 12 / 16 | secondary details, dates |
| `text-sm` | 14 / 20 | forms, lists, buttons |
| `text-md` | 15 / 22 | card titles and main items |
| `text-base` | 16 / 24 | body text and text fields (16 px avoids zoom on iPhone) |
| `text-lg` / `text-xl` | 18 / 20 | featured figures |
| `text-2xl` → `sm:text-title` | 24 → 28 | page titles (`h1`) |
| `text-3xl` / `text-4xl` | 30 / 36 | home greeting (tablet and up), big percentages |

- Amounts and counters use `tabular` (digits that all have the same width).
- Allowed exceptions:
  - the "RoomieHub" logo (17 px);
  - the initials in the 20 px avatar (9 px).

## Shape, spacing and depth

- **Radius:**
  - cards: `rounded-[--radius-card]` (20 px);
  - buttons and fields: `rounded-xl`;
  - chips and avatars: `rounded-full`.
- **Shadows:**
  - `shadow-card` for resting cards;
  - `shadow-float` for whatever floats (floating button, toasts, menus).
- **Spacing:** steps of 4 px. Inside a card use `p-4`/`p-5`; between cards use `gap-5`.
- **Safe areas:** the `safe-top` / `safe-bottom` classes and `viewport-fit=cover`. The content leaves room for the bottom navigation, the floating button and the bottom inset of the phone.

## Touch

- On touch screens (`touch:` variant = `@media (pointer: coarse)`) **every control is at least 44 × 44 px**:
  - `Button` already does this;
  - for a small control that sits alone (circular checkbox, text link) use `.touch-target`, which adds an invisible 44 px area around it without changing how it looks;
  - controls that sit side by side (colors, theme buttons, tabs) grow with `touch:h-11 touch:w-11`, so their areas don't overlap.
- With a mouse they stay compact.
- `e2e/targets.spec.ts` checks 10 screens on a phone and fails if a smaller control appears.
- **Vibration** (`haptic()` in `src/lib/haptics.ts`):
  - short pulses when you mark something done;
  - it can be turned off in Ajustes → Preferencias → Vibración;
  - it never vibrates if the system asks for reduced motion.

## Motion

- Short and with no waiting:
  - pages 320 ms;
  - sheets 420 ms;
  - dialogs 260 ms;
  - press `scale(0.97)`.
- `prefers-reduced-motion: reduce` turns every animation and transition down to 1 ms. This includes the launch screen and the confetti.

## Screen states

Every screen covers these four states:

| State | Component |
|---|---|
| Loading | `PageSkeleton` / `Skeleton` (shimmer, `aria-busy`) |
| Empty | `EmptyState`: the SVG illustration in the section color, plus the icon, a short title, the next step and the button that resolves it. `compact` inside cards. |
| Error | `ErrorBoundary`: "Algo falló aquí" + **Reintentar**; the rest of the app keeps working. Load errors: "Reintentar" in `guards.tsx`. |
| Offline | top banner, changes waiting to be sent, and the cached copy (IndexedDB) |

## Home notices

- One pattern for the dismissible cards at the top of the home screen: `Card` with a 40 px tinted icon tile, a `text-md` semibold title, one or two lines of `text-sm text-muted`, a small primary button and an **X** button (`aria-label` says what it closes).
- Used by `TourOfferCard` (quick guide for people who already used the app) and `WhatsNewCard` ("RoomieHub se actualizó", once per phone after an update; not in the demo).

## Export and print

- `ExportButtons` (`src/components/shared/`): two `ghost` `sm` buttons, **CSV** and **PDF**, disabled when there is nothing to export.
- PDF is a print-only page (`#rh-print`, black on white, a plain table) that the phone saves with "Guardar como PDF". Everything else is hidden while printing (`@media print` in `index.css`).
- Used by Finanzas (the month) and Tareas → Historial (a date range).

## Launch and theme

- **Launch screen:**
  - the logo is inline in `index.html` (no extra download), on the background of the theme in use;
  - `public/theme-init.js` applies the saved theme before the first paint;
  - React replaces it when it paints.
- **Status bar (`theme-color`):**
  - the same color as the app background in each theme;
  - two `media` meta tags for the system theme, and `PreferencesProvider` updates them when you pick a theme by hand.

## Charts (`src/components/charts/Charts.tsx`)

- No library: SVG/HTML.
- One series needs no legend (the title names it). Two series get a legend **plus** the value written next to each bar.
- Every chart has a **Ver como tabla** button with the exact numbers, and a hidden table for screen readers.

## How to check a visual change

1. `npm run test:e2e`: includes `e2e/visual.spec.ts`, which compares 6 screens × light/dark × phone/desktop against the references in `e2e/visual.spec.ts-snapshots/` (made on Windows; on the Linux CI they are skipped).
2. If the change was intentional: `npx playwright test e2e/visual.spec.ts --update-snapshots`, review the new images and commit them.
3. `e2e/a11y.spec.ts` (axe, AA contrast) and `e2e/targets.spec.ts` (44 px) must still pass.
