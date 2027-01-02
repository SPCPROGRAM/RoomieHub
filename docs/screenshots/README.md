# Capturas de pantalla · RoomieHub

Capturas reales generadas contra el build de producción (`v0.7.1-beta`) en español, en resolución 2× (Pixel 7 para móvil y `1366×860` para escritorio), cubriendo tema claro y oscuro.

## Vistas actuales (`after/`)

| Pantalla | Plataforma y tema | Captura |
|---|---|---|
| Inicio (escritorio) | Escritorio · Oscuro | ![](after/dashboard-dark-desktop.jpg) |
| Inicio (móvil) | Android · Claro | ![](after/home-light-android.jpg) |
| Tareas y turnos ofrecidos | Android · Oscuro | ![](after/chores-dark-android.jpg) |
| Estadísticas | Android · Oscuro | ![](after/stats-dark-android.jpg) |
| Novedades (línea de tiempo) | Android · Oscuro | ![](after/about-dark-android.jpg) |
| Finanzas (módulo opcional) | Escritorio · Claro | ![](after/finances-light-desktop.jpg) |
| Mercado (módulo opcional) | Android · Claro | ![](after/shopping-light-android.jpg) |
| Ajustes | Android · Claro | ![](after/settings-light-android.jpg) |

## Comparativa histórica: Fase 7 (`before/` vs `after/`)

| Pantalla | Antes (`v0.6`) | Después (`v0.7.1`) |
|---|---|---|
| Inicio (móvil, claro) | ![](before/home-light-android.jpg) | ![](after/home-light-android.jpg) |
| Mercado (móvil, claro) | ![](before/shopping-light-android.jpg) | ![](after/shopping-light-android.jpg) |
| Estadísticas (móvil, oscuro) | ![](before/stats-dark-android.jpg) | ![](after/stats-dark-android.jpg) |
| Tareas (móvil, oscuro) | ![](before/chores-dark-android.jpg) | ![](after/chores-dark-android.jpg) |
| Ajustes (móvil, claro) | ![](before/settings-light-android.jpg) | ![](after/settings-light-android.jpg) |
| Finanzas (escritorio, claro) | ![](before/finances-light-desktop.jpg) | ![](after/finances-light-desktop.jpg) |

## Mejoras visuales consolidadas

1. **Tipografía Inter propia:** cargada localmente para consistencia entre Android, Linux, macOS y Windows.
2. **Escala tipográfica y contraste AA:** tokens consistentes (`text-2xs`, `text-md`, `text-title`), tema claro y oscuro validados con axe.
3. **Gráficas accesibles:** paleta Okabe–Ito apta para daltonismo y botón «Ver como tabla» en cada gráfica.
4. **Objetivo táctil mínimo de 44 px:** controles, pestañas y acciones cómodas con una mano (`e2e/targets.spec.ts`).
5. **Novedades en línea de tiempo:** historial ordenado automáticamente por categoría (**Novedad**, **Mejora**, **Bug · Solucionado**) y columna lateral fija en escritorio.
