# Phase 7 (v0.7): before and after

The same 6 screens of the demo, before the visual polish (`before/`) and after it (`after/`), all in Spanish:
- 5 on a phone (Pixel 7), mixing light and dark themes;
- 1 on desktop.

| Screen | Before | After |
|---|---|---|
| Inicio (phone, light) | ![](before/home-light-android.jpg) | ![](after/home-light-android.jpg) |
| Mercado (phone, light) | ![](before/shopping-light-android.jpg) | ![](after/shopping-light-android.jpg) |
| Estadísticas (phone, dark) | ![](before/stats-dark-android.jpg) | ![](after/stats-dark-android.jpg) |
| Tareas (phone, dark) | ![](before/chores-dark-android.jpg) | ![](after/chores-dark-android.jpg) |
| Ajustes (phone, light) | ![](before/settings-light-android.jpg) | ![](after/settings-light-android.jpg) |
| Finanzas (desktop, light) | ![](before/finances-light-desktop.jpg) | ![](after/finances-light-desktop.jpg) |

## Inconsistencies fixed

1. **Font:** "Inter" was declared but never loaded, so each phone showed its own font (Roboto, Segoe…).
   - Now it is self-hosted, and every phone shows the same letters.
2. **Font sizes:** 30+ loose values (`text-[11px]`, `text-[15px]`, `text-[26px]`…).
   - Replaced by a named scale (`text-2xs`, `text-md`, `text-title`).
   - Every page title uses the same size.
3. **Demo banner:** took 4 lines on the phone because the text was squeezed next to the buttons.
   - Now: text on 2 lines, actions below.
4. **Guía rápida card:** its text was squeezed between the button and the X.
   - Now the button sits under the text.
5. **Mercado:** three buttons in the header pushed the main action to a second line.
   - "Estoy en la tienda" and "Plantillas" moved to a row of secondary tools.
6. **Estadísticas, category bars:** all teal, while the dot next to each one was another color (contradictory).
   - Now one palette and no false dots.
7. **Estadísticas, "Gastos por mes":** the title was cut off on the phone by the totals beside it.
   - The totals moved under the title.
8. **Charts:** teal/violet colors that are hard to tell apart with color blindness.
   - Now Okabe–Ito, plus a "Ver como tabla" button on every chart.
9. **Finanzas, wording:** it said "Pagó Tú".
   - Now it says "Pagaste".
10. **Finanzas, month selector:** cut off on desktop ("diciembre de 202…").
11. **Floating "Marcar tarea" button:** covered the last item of long lists.
    - The page now leaves room for the button and the phone's bottom inset.
12. **Small controls on the phone:** pencils, trash cans, checkboxes, color circles, theme buttons, tabs and the demo banner links were 16–36 px.
    - Now everything measures at least 44 px with a finger (`e2e/targets.spec.ts` checks it).
13. **Status bar:** always teal, even in light mode, where it looked like a strip glued on.
    - Now it takes the app background color of each theme.
14. **Launch screen:** a blank screen while the app loaded.
    - Now the logo appears right away, on the color of the theme in use.
15. **Empty states:** a lone icon.
    - Now a small illustration tinted with each section's color.
16. **Mercado quick-add hint:** cut off on the phone.
    - Now shorter.
