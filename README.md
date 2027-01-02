<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg" />
  <img alt="RoomieHub — Tu gente. Un hogar. Todo organizado." src="docs/assets/banner-dark.svg" width="100%" />
</picture>

<br />
<br />

[![Abrir app en vivo](https://img.shields.io/badge/Abrir_app_en_vivo-roomiehub--drab.vercel.app-0f766e?style=for-the-badge&logo=vercel&logoColor=white)](https://roomiehub-drab.vercel.app)
[![CI](https://img.shields.io/github/actions/workflow/status/SPCPROGRAM/RoomieHub/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/SPCPROGRAM/RoomieHub/actions/workflows/ci.yml)
![Versión](https://img.shields.io/badge/Versión-0.7.1--beta-10b981?style=for-the-badge)

![React 19](https://img.shields.io/badge/React_19-111827?style=flat-square&logo=react&logoColor=61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript_Strict-111827?style=flat-square&logo=typescript&logoColor=3178c6)
![Vite 8](https://img.shields.io/badge/Vite_8-111827?style=flat-square&logo=vite&logoColor=a78bfa)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_4-111827?style=flat-square&logo=tailwindcss&logoColor=38bdf8)
![Supabase](https://img.shields.io/badge/Supabase_RLS-111827?style=flat-square&logo=supabase&logoColor=3ecf8e)
![PWA](https://img.shields.io/badge/PWA_Offline-111827?style=flat-square&logo=pwa&logoColor=5a0fc8)

<p>
  <a href="#-vista-previa">Capturas</a> ·
  <a href="#-funcionalidades">Funcionalidades</a> ·
  <a href="#-arquitectura">Arquitectura</a> ·
  <a href="#-puesta-en-marcha-local">Instalación</a> ·
  <a href="#-documentación">Documentación</a>
</p>

</div>

---

**RoomieHub** es una aplicación web progresiva (**PWA**) diseñada primero para **Android** y lista para escritorio, pensada para organizar un apartamento compartido de **2 a 20 roomies**: turnos con rotación justa, tareas con hora exacta, modo **Solo en casa**, balance de favores transparente, tablero del hogar, calendario, reportes de daños con fotos y estadísticas. **Finanzas** y **Mercado** son módulos opcionales activables por hogar. Disponible en **español e inglés** (moneda predeterminada `COP`).

---

## 📸 Vista previa

### Escritorio · Modo oscuro

<p align="center">
  <img src="docs/screenshots/after/dashboard-dark-desktop.jpg" alt="Inicio de RoomieHub en escritorio (modo oscuro)" width="100%" />
</p>

### Móvil (Android · claro y oscuro)

<table>
  <tr>
    <td align="center" width="25%">
      <img src="docs/screenshots/after/home-light-android.jpg" alt="Inicio móvil claro" width="100%" />
      <br />
      <sub><strong>Inicio</strong> · Progreso y avisos</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/after/chores-dark-android.jpg" alt="Tareas móvil oscuro" width="100%" />
      <br />
      <sub><strong>Tareas</strong> · Turnos y ausencias</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/after/stats-dark-android.jpg" alt="Estadísticas móvil oscuro" width="100%" />
      <br />
      <sub><strong>Estadísticas</strong> · Gráficas AA</sub>
    </td>
    <td align="center" width="25%">
      <img src="docs/screenshots/after/about-dark-android.jpg" alt="Novedades móvil oscuro" width="100%" />
      <br />
      <sub><strong>Novedades</strong> · Línea de tiempo</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>Ver más pantallas</strong> (Finanzas escritorio, Mercado y Ajustes en móvil)</summary>
<br />

<p align="center">
  <img src="docs/screenshots/after/finances-light-desktop.jpg" alt="Finanzas en escritorio (modo claro)" width="100%" />
  <br />
  <sub><strong>Finanzas (módulo opcional)</strong> · Gastos compartidos, saldos y exportación CSV/PDF</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/after/shopping-light-android.jpg" alt="Mercado móvil claro" width="60%" />
      <br />
      <sub><strong>Mercado (módulo opcional)</strong> · Alta rápida por texto o voz y modo tienda</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/after/settings-light-android.jpg" alt="Ajustes móvil claro" width="60%" />
      <br />
      <sub><strong>Ajustes</strong> · Perfil, tema, idioma, módulos y notificaciones</sub>
    </td>
  </tr>
</table>

Más comparativas antes/después en [docs/screenshots/README.md](docs/screenshots/README.md).

</details>

---

## ✨ Funcionalidades

### 🏠 Convivencia diaria

| Módulo | Lo que incluye |
| :--- | :--- |
| **Inicio** | Saludo según la hora, anillo de progreso semanal, tu próxima tarea y tareas con hora, avisos del tablero, balance de favores con detalle y opción **Quedar a mano**, tarjeta «Tu semana» (domingo/lunes) y aviso de novedades. |
| **Tareas y rotación** | Frecuencias flexibles (diaria, 2×semana, semanal, quincenal, cada 4 semanas, días específicos, puntual), rotación *cada vez*, *semanal* o *persona fija*, participantes por tarea, esfuerzo `1–5`, pasos (hasta 12), foto de evidencia, comentarios, reacciones, intercambio, ofrecer/tomar turno, recordar a un roomie e historial exportable a **CSV/PDF**. |
| **Ausencias y «Solo en casa»** | **Fuera de casa** reasigna turnos al siguiente roomie y los devuelve al regresar. Si todos los demás viajan, activa **Solo en casa / Apto vacío** para omitir o restaurar días con un toque sin generar deuda en «Compensar al volver». |
| **Tareas con hora exacta** | Botón **«Marcar tarea»** (qué, cuándo y quién) con notificación push puntual; al completarla cierra automáticamente el turno semanal que cubre. |
| **Calendario y Tablero** | Calendario mensual/semanal con eventos, recurrencia y eventos privados. Tablero con clave del WiFi para copiar con un toque, reglas de la casa, contactos y avisos con fecha. |
| **Daños y Estadísticas** | Reportes de daños con hasta 6 fotos (comprimidas y sin EXIF), prioridad, responsable y gastos vinculados. Estadísticas de cumplimiento, carga y favores con paleta apta para daltonismo (*Okabe–Ito*) y vista en tabla. |

### 🧩 Módulos opcionales por apartamento

El propietario o un administrador activa o apaga cada módulo en **Ajustes → Módulos** sin borrar datos:

- **Finanzas:** gastos divididos en partes iguales, por montos, porcentajes o partes (con reparto exacto de residuos en enteros), gastos recurrentes, saldos y pagos sugeridos confirmados por quien recibe, foto del recibo, presupuestos por categoría y exportación **CSV/PDF**.
- **Mercado:** alta rápida en una línea o por voz (`leche x2, arroz 2 kg`), sugerencias frecuentes, modo **«Estoy en la tienda»**, plantillas de listas y conversión directa de compra a gasto dividido sin contar doble.

### ⚡ Experiencia PWA y calidad técnica

- **Funciona sin conexión:** abre al instante desde caché en `IndexedDB`, permite marcar turnos, tareas y mercado offline y sincroniza en cola al volver la señal.
- **Tiempo real incremental:** los cambios de los demás roomies llegan al instante vía Supabase Realtime recargando solo las tablas afectadas.
- **Android-first:** instalable como app nativa con atajos en el ícono (*Marcar tarea*, *Mis tareas de hoy*, *Reportar daño*), notificaciones Web Push, toques mínimos de `44 px` y presupuesto de carga inicial controlado (`≤ 175 KB gzip`).
- **Seguridad y pruebas:** Row Level Security (`RLS`) en PostgreSQL probada con **PGlite** (PostgreSQL real en proceso), pruebas unitarias/UI con **Vitest + Testing Library** y E2E + accesibilidad **axe AA** con **Playwright**.

---

## 🏗️ Arquitectura

```mermaid
flowchart LR
  subgraph Client["PWA · React 19 + TypeScript + Tailwind 4"]
    UI["Pantallas y formularios\n(React Router 8 · Zod · i18next)"]
    DOM["Dominio puro\n(rotación, favores, dinero, fechas)"]
    OFF["Caché IndexedDB\n+ Cola offline + Workbox SW"]
    UI --> DOM
    UI --> OFF
  end

  REPO{{"Interfaz Repository"}}
  UI --> REPO

  subgraph Cloud["Supabase · Producción"]
    AUTH["Auth"]
    DB["PostgreSQL + RLS\n(migraciones + RPC)"]
    RT["Realtime"]
    ST["Storage (fotos)"]
    FN["Edge Function notify\n→ Web Push"]
  end

  DEMO["DemoRepository\n(localStorage · sin backend)"]

  REPO --> AUTH
  REPO --> DB
  REPO --> RT
  REPO --> ST
  DB --> FN
  REPO -. "sin credenciales" .-> DEMO
```

---

## 🛠️ Puesta en marcha local

Requisitos: **Node.js 20+** (probado en Node 24).

```bash
git clone https://github.com/SPCPROGRAM/RoomieHub.git
cd RoomieHub
npm install
cp .env.example .env.local     # en Windows: copy .env.example .env.local
npm run dev                    # http://localhost:5173
```

- **Sin credenciales de Supabase** la app inicia en **modo demostración**: un hogar ficticio guardado en `localStorage` para probar toda la app al instante sin crear cuentas ni tocar servidores.
- **Con Supabase** (uso real del hogar), completa `.env.local` y aplica las migraciones siguiendo [docs/SUPABASE.md](docs/SUPABASE.md).

<details>
<summary><strong>Scripts disponibles</strong></summary>
<br />

| Comando | Qué hace |
| :--- | :--- |
| `npm run dev` | Servidor local de desarrollo (Vite) |
| `npm run build` | Verificación de tipos + build de producción en `dist/` (con Service Worker) |
| `npm run preview` | Sirve el build de producción localmente |
| `npm run typecheck` | Verificación estricta de TypeScript (`tsc -b --noEmit`) |
| `npm run lint` | Análisis estático con ESLint |
| `npm test` | Todas las pruebas Vitest (dominio, componentes y migraciones SQL en PGlite) |
| `npm run test:db` | Solo migraciones, RLS y RPC sobre PostgreSQL (PGlite) |
| `npm run test:e2e` | Pruebas Playwright en Pixel 7 y escritorio (`npx playwright install chromium` la 1.ª vez) |
| `npm run db:bundle` | Regenera `supabase/setup_all.sql` a partir de todas las migraciones |
| `npm run icons` | Regenera los iconos PWA desde `public/favicon.svg` |
| `npm run size` | Comprueba el presupuesto de carga inicial JS (`≤ 175 KB gzip`, corre en CI) |

</details>

<details>
<summary><strong>Variables de entorno</strong></summary>
<br />

Ver [.env.example](.env.example). Solo claves públicas de cliente:
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL`, `VITE_ENABLE_DEMO`, `VITE_VAPID_PUBLIC_KEY`.

> ⚠️ **Nunca** expongas la `service_role` key en el frontend ni en el repositorio.

</details>

<details>
<summary><strong>Estructura del proyecto</strong></summary>
<br />

```text
src/
  domain/        lógica pura y probada: dinero, rotación, favores, fechas, calendario, estadísticas, esquemas Zod
  services/      acceso a datos: interfaz Repository + SupabaseRepository + DemoRepository, caché offline
  providers/     estado global: auth, apartamento (snapshot + realtime), preferencias, toasts
  hooks/         useHousehold (vistas derivadas), useOnline
  components/    ui/ (botones, campos, hojas modales…), layout/ (shell, navegación, banners), charts/, shared/
  features/      una carpeta por módulo (páginas y formularios)
  i18n/          es.ts / en.ts (tipado que garantiza paridad total de claves)
  router/        rutas y guardas
supabase/
  migrations/    esquema incremental, funciones RPC, RLS, storage y realtime (setup_all.sql = bundle completo)
  functions/     Edge Function `notify` (avisos push)
tests/           unit/, components/, db/ (migraciones sobre PGlite)
e2e/             pruebas Playwright (flujos, objetivos táctiles, accesibilidad axe)
docs/            documentación técnica, banners y capturas
```

</details>

---

## 📚 Documentación

| Guía | Contenido |
| :--- | :--- |
| [Arquitectura](docs/ARCHITECTURE.md) | Decisiones técnicas, flujo de datos y separación de capas |
| [Base de datos](docs/DATABASE.md) | Modelo relacional, políticas RLS y diagrama ER |
| [Supabase](docs/SUPABASE.md) | Configuración del proyecto, storage y migraciones |
| [Despliegue en Vercel](docs/DEPLOYMENT.md) | Variables, builds y flujo de publicación |
| [Instalación en Android](docs/ANDROID.md) y [Guía roomies](docs/ROOMIES.md) | Cómo instalar la PWA e invitar a tu apartamento |
| [Notificaciones push](docs/NOTIFICATIONS.md) | Claves VAPID y Edge Function `notify` |
| [Sistema de diseño](docs/DESIGN.md) y [Calidad](docs/QUALITY.md) | Paletas, tipografía, accesibilidad y presupuestos |
| [Mantenimiento](docs/MAINTENANCE.md) y [Hoja de ruta](docs/ROADMAP.md) | Operación rutinaria y próximas versiones (`v0.8` → `v1.0`) |

---

<div align="center">

Hecho por **SPC Labs (Sebastián Prieto)** · [github.com/SPCPROGRAM](https://github.com/SPCPROGRAM)

</div>
