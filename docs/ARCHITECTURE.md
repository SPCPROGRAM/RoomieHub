# Arquitectura

## Visión general

```mermaid
flowchart LR
  subgraph Navegador / Android (PWA)
    UI[Páginas por módulo] --> H[useHousehold]
    H --> AP[ApartmentProvider\nsnapshot + run()]
    AP --> R{{Repository}}
    R --> SR[SupabaseRepository]
    R --> DR[DemoRepository\nlocalStorage]
    AP --> C[(Copia local\nIndexedDB)]
    AP --> Q[(Cola sin conexión\nIndexedDB)]
    SW[Service worker\nWorkbox] -.precache estáticos.-> UI
  end
  SR -->|HTTPS + JWT| PG[(Supabase PostgreSQL\nRLS + RPC + triggers)]
  SR --> ST[(Storage\nmaintenance-photos)]
  PG -->|Realtime| AP
```

- **Dominio puro (`src/domain`)**: todo cálculo importante (división de gastos, saldos, liquidaciones sugeridas, rotación, recurrencias, estadísticas, validaciones) vive en funciones puras sin React ni red, con pruebas unitarias.
- **Repository**: una interfaz única con dos implementaciones. `SupabaseRepository` es el backend real; `DemoRepository` reproduce las mismas reglas en el navegador para el modo demostración. Las páginas no saben cuál se usa.
- **Snapshot por apartamento**: un hogar genera pocos datos, así que el `ApartmentProvider` carga todo el apartamento de una vez (con paginación por encima de 1000 filas), lo deriva en memoria y lo recarga tras cada escritura confirmada o al volver a la pestaña. Los cambios de otros roomies llegan por Realtime y solo recargan lo que cambió (ver «Realtime incremental»).
- **Escrituras (`run`)**: cada cambio pasa por `run()`, que (1) rechaza si no hay conexión, (2) espera la confirmación del servidor, (3) recarga el snapshot y (4) solo entonces muestra «guardado». No hay actualizaciones optimistas: un gasto nunca se muestra como registrado sin confirmación.

## Seguridad

- La seguridad está en la base de datos, no en el frontend: RLS en todas las tablas, funciones `SECURITY DEFINER` con `search_path` fijo solo donde hace falta (membresía, invitaciones, perfil inicial, triggers de historial).
- **Aislamiento multi-tenant doble**: (1) políticas `is_member(apartment_id)` y (2) claves foráneas **compuestas** `(apartment_id, id)` que impiden referenciar filas de otro apartamento aunque se adivine un UUID, y `(apartment_id, user_id)` hacia `apartment_members` para que solo integrantes puedan ser pagadores, responsables o asignados.
- Privilegios por columna: nadie puede reescribir `created_by` ni `apartment_id` de un gasto, ni los usos de una invitación.
- `activity_logs` solo lo escriben triggers; los clientes no pueden insertar ni modificar historial.
- Invitaciones: código de 10 caracteres (~50 bits) generado con aleatoriedad criptográfica, caducidad (7 días por defecto, máx. 30), número de usos, revocables, y límite de integrantes del apartamento.
- El cliente solo usa la clave pública (`anon`). Las fotos están en un bucket privado y se sirven con URLs firmadas de 1 hora.

## Rotación semanal (decisión clave)

Cada tarea avanza un «ciclo» cada `intervalo` semanas (1 para diaria/2×semana/semanal, 2 quincenal, 4 «mensual»). En el ciclo *k* le toca a `orden[(offset_de_la_tarea + k) mod n]`. Las tareas tienen offsets distintos, así que en una semana se reparten entre personas distintas y, en *n* ciclos, todos hacen todas las tareas el mismo número de veces.

- Los turnos son filas guardadas (`chore_assignments`). Generar una semana **solo inserta lo que falta** (`UNIQUE (chore_id, week_start, occurrence)` + `ON CONFLICT DO NOTHING`), por lo que es idempotente, segura si dos roomies abren la app a la vez y **nunca cambia asignaciones históricas**.
- La semana actual se genera automáticamente al abrir la app (si está activado). También se puede generar manualmente una semana futura.
- «Reiniciar rotación» mueve el ancla a la semana actual y regenera solo los turnos *pendientes* de esa semana; lo ya hecho y las semanas anteriores no cambian.
- Los intercambios cambian el responsable de dos turnos pendientes de la misma semana y conservan `original_assignee_id`.
- La detección de repeticiones avisa si una tarea cae en la misma persona N ciclos seguidos (N configurable).

## Dinero

- Montos en **enteros** (`BIGINT`, pesos COP sin decimales). El formulario acepta `120000`, `120.000` o `$ 120.000` y rechaza decimales.
- División equitativa: `base = total div n`; el residuo `total mod n` se reparte de a 1 a los primeros participantes en orden de ingreso al apartamento. Así las partes **siempre** suman exactamente el total. La misma regla existe en SQL (`split_equally`) y en TypeScript (`splitEqually`), ambas probadas.
- Un *constraint trigger* diferido verifica al cerrar cada transacción que las partes de cada gasto sumen su monto.
- **Pagos entre roomies (`settlements`) no son gastos**: solo mueven saldos, no cuentan en estadísticas de gasto, y así no hay doble conteo.
- Saldo = pagado − su parte + pagos enviados − pagos recibidos. Las sugerencias de liquidación usan un algoritmo voraz (mayor deudor paga a mayor acreedor).

## Offline y PWA

- Workbox precachea la app (HTML, JS, CSS, iconos, letra Inter): la interfaz abre sin conexión.
- **Copia local** (`src/services/snapshotCache.ts`, IndexedDB): el último snapshot confirmado por el servidor, por usuario y apartamento, sin códigos de invitación. La app abre al instante con ella y se actualiza detrás. Se borra al cerrar sesión. Sin señal se muestra un aviso con la hora de la última sincronización.
- **Cola sin conexión (0.7)** (`src/domain/offline.ts` + `src/services/offlineQueue.ts`, IndexedDB por persona y apartamento): solo cuatro acciones se pueden hacer sin señal, con `h.mark(op)`:
  - marcar / desmarcar un turno;
  - marcar hecha una tarea con hora;
  - marcar comprado / pendiente un artículo del mercado.

  Se muestran al momento sobre la copia local y se envían **en orden** al volver la conexión, con la hora en que se hicieron. Un problema de red detiene el envío y guarda el resto; cualquier otra respuesta (alguien lo hizo antes, ya no existe) descarta esa acción para que la cola nunca se atasque, y se avisa cuántas se enviaron o descartaron.
- **El dinero nunca se encola**: gastos, pagos y cualquier otra escritura siguen pasando por `run()`, que sin conexión se bloquea con un mensaje.
- Las peticiones a Supabase no las cachea el service worker.
- Actualizaciones: cuando hay una versión nueva, la app ofrece «Actualizar» (registro en modo `prompt`).

## Tareas con hora exacta (0.7)

- Tabla propia `adhoc_tasks` (no se reutiliza `chore_assignments`: relajar sus reglas de rotación no sería aditivo y rompería la 0.6). Estados: planeada, en curso, hecha, no hecha, cancelada.
- «Hecha» solo se marca con la RPC `complete_adhoc_task`: en la misma transacción cierra el turno vinculado (`linked_assignment_id`) de la semana; si el turno era de otra persona queda como favor.
- Horas guardadas como instantes (`timestamptz`) y mostradas en la zona del apartamento (`src/domain/dates.ts`: `dateInZone`, `zonedTimeToISO`).
- Avisos: el cron `roomiehub-slot` llama cada 5 minutos a la función `notify` (job `slot`), que envía el aviso a la hora exacta y un recordatorio a los 60 min sin duplicar (`adhoc:{id}:{scheduled_at}`).
- Lógica pura en `src/domain/adhoc.ts` (choques, autocompletar, turno vinculable, «mis tareas de hoy»).

## Realtime incremental (0.7)

- `repo.subscribe` avisa **qué tabla** cambió. El provider junta los avisos durante 400 ms y recarga solo esas tablas (`refreshParts`), que se mezclan sobre el snapshot en pantalla.
- Si llega un aviso sin tabla conocida, recarga todo (caso seguro). Al volver a la pestaña también se recarga todo.

## Módulos opcionales: Finanzas y Mercado (0.7)

- Interruptor **por apartamento**: columnas `apartments.finances_enabled` y `shopping_enabled`. Solo el propietario o un administrador las cambia (Ajustes → Módulos, RPC `set_apartment_modules`); el cambio llega a todos en tiempo real.
- **Apartamentos que ya existían: ambos encendidos. Apartamentos nuevos: nacen con ambos apagados.**
- Apagado, el módulo desaparece de todas partes (menú, rutas, inicio, estadísticas, calendario, accesos, avisos y resumen semanal) y **el servidor rechaza escrituras** (las políticas RLS usan `module_enabled(apartment, módulo)`). **No se borra nada**: al volver a encenderlo los datos reaparecen.
- `src/config/features.ts` queda como interruptor maestro de emergencia (en `true`); la fuente de verdad es el apartamento. `useModules()` combina ambos. `DemoRepository` aplica la misma regla.

## Decisiones menores tomadas

| Decisión | Motivo |
|---|---|
| Sin librería de gráficos: SVG/HTML propios | Bundle más ligero; paleta validada para daltonismo en claro y oscuro |
| Sin React Query | El snapshot por apartamento cubre el caso y evita una dependencia |
| «Mensual» de tareas = cada 4 semanas | La rotación trabaja en semanas; mantiene la justicia del ciclo |
| Eliminar una tarea la archiva | Conserva el historial de turnos y completados |
| Integrantes que salen quedan con `left_at` | No se pierde historial financiero ni de tareas |
| Avisos push con la Edge Function `notify` + pg_cron | Llegan con la app cerrada; ver [NOTIFICATIONS.md](NOTIFICATIONS.md) |
| Exportar a PDF = vista de impresión | Sin librería de PDF: el teléfono la guarda con «Guardar como PDF» (`#rh-print`) |
| CSV con «;» en español | Excel en español usa la coma como decimal |
| Moneda por apartamento (COP por defecto) | Sin conversión de divisas |
| Fotos en demo solo en memoria | Evita llenar `localStorage` |
