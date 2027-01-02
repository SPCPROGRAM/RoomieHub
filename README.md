# RoomieHub

**Tu gente. Un hogar. Todo organizado.**

[![CI](https://github.com/SPCPROGRAM/RoomieHub/actions/workflows/ci.yml/badge.svg)](https://github.com/SPCPROGRAM/RoomieHub/actions/workflows/ci.yml)
![Versión](https://img.shields.io/badge/versión-0.7.1--beta-10b981)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ecf8e?logo=supabase&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Android%20%26%20Desktop-0f766e)

**App en vivo:** [roomiehub-drab.vercel.app](https://roomiehub-drab.vercel.app)

RoomieHub es una aplicación web progresiva (PWA) para administrar un apartamento compartido (de 2 a 20 roomies): turnos de tareas con rotación justa, tareas con hora exacta, modo **Solo en casa**, favores claros con opción de perdonar turnos, calendario, reportes de daños con fotos, estadísticas e historial de actividad. **Finanzas** (gastos divididos, saldos y pagos) y **Mercado** (lista compartida) son módulos opcionales que el propietario o un administrador enciende por apartamento. Pensada primero para Android (instalable desde Chrome) y lista también en escritorio. Interfaz en español e inglés, moneda predeterminada COP.

## Vista previa

| Inicio (móvil claro) | Tareas (móvil oscuro) | Estadísticas (móvil oscuro) |
| :---: | :---: | :---: |
| ![Inicio en móvil claro](docs/screenshots/after/home-light-android.jpg) | ![Tareas en móvil oscuro](docs/screenshots/after/chores-dark-android.jpg) | ![Estadísticas en móvil oscuro](docs/screenshots/after/stats-dark-android.jpg) |

> Más comparativas y capturas en [docs/screenshots/README.md](docs/screenshots/README.md).

## Funcionalidades

| Módulo | Qué incluye |
|---|---|
| Inicio (dashboard) | Saludo, anillo de progreso de tu semana, tus tareas de hoy y la próxima, favores con detalle («quién te debe turnos», motivo, fecha y opción **Quedar a mano**), avisos del tablero, tarjeta «Tu semana» (domingo y lunes), aviso «RoomieHub se actualizó», accesos rápidos y, si están activos, gastos, saldo y compras |
| Tareas | Crear/editar/pausar/eliminar, frecuencia (diaria, 2×semana, semanal, quincenal, cada 4 semanas, días específicos, una vez), modos de rotación (cada vez, cada semana, persona fija), participantes, esfuerzo 1–5, pasos (hasta 12), foto de evidencia, comentarios y reacciones, intercambio, ofrecer/tomar turno, **Fuera de casa**, modo **Solo en casa / Apto vacío**, recordar a un roomie, reparto justo, historial con buscador, rango de fechas y exportación CSV/PDF, buscador del catálogo |
| Tareas con hora exacta | «Marcar tarea»: qué, cuándo (ahora, en 30 min, hoy 6 p. m.…) y quién; aviso push a esa hora y recordatorio; al marcarla hecha cierra el turno de la semana que cubre; funciona sin conexión |
| Finanzas (opcional) | Gastos divididos en partes iguales, por montos, por porcentajes o por partes (enteros, reparto de residuos); gastos recurrentes; saldos y pagos sugeridos; pagos que confirma quien recibe; foto del recibo; presupuesto por categoría; exportar el mes a CSV/PDF |
| Calendario | Vista mensual y semanal, eventos/pagos/recordatorios/mantenimiento, recurrencia, eventos privados, turnos y tareas con hora |
| Mercado (opcional) | Alta rápida por texto o voz («leche x2, arroz»), sugerencias, unidades y categorías, responsable y dueño del artículo, modo tienda, historial y «volver a comprar», compra → gasto sin contar doble, plantillas de lista |
| Tablero | Clave del WiFi para copiar con un toque, reglas de la casa, contactos útiles y avisos con fecha |
| Estadísticas | Cumplimiento de tareas, carga por persona, balance de favores con detalle, actividad y (con Finanzas) gastos por mes y categoría. Gráficas aptas para daltonismo con vista en tabla |
| Daños | Reportes con descripción, ubicación, prioridad, estado, responsable, hasta 6 fotos (comprimidas, sin EXIF), gastos de reparación vinculados, comentarios, historial |
| Ajustes | Perfil y color, tema, idioma, vibración, notificaciones por dispositivo, apartamento, integrantes y administradores, invitaciones, categorías, **Módulos** (Finanzas y Mercado), ayuda con guía rápida y preguntas frecuentes |
| App | Instalable en Android con atajos («Marcar tarea», «Mis tareas de hoy», «Reportar daño»), abre al instante con copia local, marca turnos/tareas/compras sin conexión, cambios de los demás en tiempo real, guía de bienvenida y Novedades en línea de tiempo |

## Tecnologías

React 19 · TypeScript (estricto) · Vite 8 · Tailwind CSS 4 · React Router 8 · Supabase (Auth, PostgreSQL, Storage, Realtime, Edge Functions) · Row Level Security · React Hook Form + Zod 4 · i18next · Lucide · vite-plugin-pwa (Workbox) · Vitest + Testing Library · PGlite (PostgreSQL real en proceso para probar migraciones) · Playwright · Vercel.

## Puesta en marcha local

Requisitos: Node.js 20 o superior (probado con Node 24).

```bash
npm install
cp .env.example .env.local     # en Windows: copy .env.example .env.local
npm run dev                    # http://localhost:5173
```

**Sin credenciales de Supabase** la app arranca en **modo demostración**: un hogar ficticio con tres roomies («Valentina (demo)», «Mateo (demo)», «Sofía (demo)») guardado solo en el `localStorage` de tu navegador. Sirve para probar todo sin crear cuentas y nunca envía datos a Supabase.

**Con Supabase** (uso real por los roomies) completa `.env.local` y aplica las migraciones: ver [docs/SUPABASE.md](docs/SUPABASE.md).

## Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Comprobación de tipos y build de producción en `dist/` (incluye service worker) |
| `npm run preview` | Sirve el build de producción |
| `npm run typecheck` | TypeScript sin emitir |
| `npm run lint` | ESLint |
| `npm test` | Todas las pruebas Vitest (unitarias, componentes y base de datos) |
| `npm run test:db` | Solo las pruebas de migraciones, RLS y RPC sobre PostgreSQL (PGlite) |
| `npm run test:e2e` | Playwright en Android (Pixel 7) y escritorio, contra el build de producción (`npx playwright install chromium` la primera vez) |
| `npm run icons` | Regenera los iconos PWA desde `public/favicon.svg` |
| `npm run db:bundle` | Regenera `supabase/setup_all.sql` a partir de todas las migraciones |
| `npm run size` | Mide la primera carga de JavaScript (presupuesto 175 KB gzip; corre en CI) |

## Variables de entorno

Ver [.env.example](.env.example). Solo claves públicas: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_URL`, `VITE_ENABLE_DEMO`, `VITE_VAPID_PUBLIC_KEY`. **Nunca** pongas la `service_role` key en el cliente.

## Documentación

- [Arquitectura y decisiones técnicas](docs/ARCHITECTURE.md)
- [Modelo de datos y diagrama entidad-relación](docs/DATABASE.md)
- [Configuración de Supabase y migraciones](docs/SUPABASE.md)
- [Despliegue en Vercel](docs/DEPLOYMENT.md)
- [Instalación en Android](docs/ANDROID.md)
- [Guía para incorporar a los roomies](docs/ROOMIES.md)
- [Notificaciones push](docs/NOTIFICATIONS.md)
- [Sistema de diseño](docs/DESIGN.md) y [mediciones de calidad](docs/QUALITY.md)
- [Mantenimiento](docs/MAINTENANCE.md) y [hoja de ruta](docs/ROADMAP.md)

## Estructura

```text
src/
  domain/        lógica pura y probada: dinero, rotación, fechas, calendario, estadísticas, esquemas Zod, tipos
  services/      acceso a datos: interfaz Repository + Supabase + demo local, caché offline, errores
  providers/     estado global: auth, apartamento (snapshot + realtime), preferencias, toasts
  hooks/         useHousehold (vistas derivadas), useOnline
  components/    ui/ (botones, campos, hojas modales…), layout/ (shell, navegación, banners), charts/, shared/
  features/      una carpeta por módulo (páginas y formularios)
  i18n/          es.ts / en.ts (con tipado que obliga a tener las mismas claves)
  router/        rutas y guardas
supabase/migrations/   esquema, funciones, RLS, storage y realtime (setup_all.sql = todas juntas)
supabase/functions/    Edge Function `notify` (avisos push)
tests/           unit/, components/, db/ (migraciones sobre PGlite)
e2e/             Playwright
docs/            documentación y capturas
```

---

Hecho por **SPC Labs (Sebastián Prieto)** · [github.com/SPCPROGRAM](https://github.com/SPCPROGRAM)
