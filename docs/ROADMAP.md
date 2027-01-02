# Hoja de ruta

## Hecho en v0.5.0 «Interfaz y Fuera de casa» (publicada el 2026-12-19)

- Colores por sección, colores por estado en los turnos (vencido, hoy, hecho).
- Nuevo inicio con anillo de progreso, mensaje de «qué te toca» y próxima tarea.
- Transiciones entre pantallas, entrada escalonada de listas, check animado y tachado que se dibuja.
- Confeti y vibración al terminar las tareas de la semana; números y barras animados.
- Hojas con resorte que se cierran deslizando hacia abajo; cargas con brillo (skeletons); estados vacíos animados.
- **Fuera de casa**: los turnos del ausente pasan al siguiente roomie en casa; al volver recupera los pendientes.

## Hecho en v0.6.0 «Convivencia» (publicada el 2026-12-25)

- **Recordar a un roomie**: «Recordarle» en el menú ⋮ de un turno pendiente de otra persona; un recordatorio por turno al día (`nudge_assignment()`).
- **Avisar a quien cubre**: push a quien asume turnos de alguien fuera de casa (`notify_cover()`).
- **Tareas puntuales**: frecuencia «Una vez» con responsable y fecha.
- **Tablero del hogar**: clave del WiFi para copiar con un toque, reglas, contactos y avisos con fecha.
- **Compensar al volver**: opcional por hogar (Rotación → «Compensar turnos cubiertos»).
- Deslizar un turno en el celular y saludo según la hora.

## Hecho en v0.6.1 «Solo en casa» (publicada el 2026-12-28)

- **Modo «Solo en casa» y «Apto vacío»**: aviso hasta qué día quedas solo y botón para omitir o restaurar esos turnos con un toque.
- Los días solo en casa ya no cuentan como «Cubre a …» ni generan deuda en «Compensar al volver».
- Etiqueta «Fuera» junto a los roomies ausentes en la carga semanal y limpieza de avisos falsos por viajes.

## Hecho en v0.7.0 (publicada el 2026-12-31)

- **Tareas con hora exacta** («Marcar tarea»), con aviso a la hora y cierre del turno vinculado.
- **Equidad**: favores, reparto justo de la carga, rachas opcionales y resumen del domingo.
- **Hogares grandes**: administradores, ofrecer/tomar turno, pasos, foto de evidencia, comentarios y reacciones.
- **Rendimiento y sin conexión**: primera carga optimizada (≤ 175 KB gzip), copia local en IndexedDB, cola sin conexión, realtime incremental, accesibilidad AA.
- **Guía rápida** de bienvenida y preguntas frecuentes.
- **Finanzas y Mercado opcionales por apartamento**, con divisiones flexibles, recurrentes, pagos confirmados, presupuestos, exportar; y en Mercado alta por voz, modo tienda, compra → gasto y plantillas.
- **Pulido visual**: letra Inter, toques de 44 px, estados vacíos ilustrados, gráficas aptas para daltonismo con tabla, sistema de diseño documentado.
- **Calidad de vida**: historial con búsqueda y CSV/PDF, buscador del catálogo, atajos de Android, tareas típicas al crear apartamento, aviso de novedades.

## Hecho en v0.7.1 «Favores claros» (publicada el 2027-01-01)

- **Detalle de favores y perdón**: tocar «quién te debe turnos» en Inicio o Estadísticas muestra tarea, fecha y motivo exacto, con opción de perdonar uno o todos («Quedar a mano»).
- **Confirmación al marcar turnos de otros**: pregunta si lo hizo el responsable (no suma favor) o si lo hiciste tú de favor.
- **Ofrecer y tomar turnos más visible**: «Ofrecer turno» en el menú ⋮ y turnos ofrecidos destacados arriba de la semana.
- **Notas de versión rediseñadas**: línea de tiempo vertical ordenada por categoría (**Novedad**, **Mejora**, **Bug · Solucionado**).

## En curso: v0.8.0 (rama `feature/0.8`)

- Inicio más limpio y calmado (tareas primero, una sola acción prioritaria en el encabezado).
- Cambio rápido de apartamento con un toque desde la barra superior en móvil.
- Formulario de nueva tarea más ágil (opciones secundarias en «Opciones avanzadas») y mercado más cómodo con una mano.
- Menor descarga inicial (~156 KB gzip) y fechas siempre alineadas a la zona horaria del hogar.

## Próxima meta: v1.0 «Estable» — salir de beta

Salir de beta depende de la confianza, no de agregar funciones.

### 1. Estabilidad y datos (obligatorio)

- [x] **Pruebas automáticas en cada `git push` y PR** (GitHub Actions: tipos, lint, pruebas, tamaño y Playwright).
- [ ] **Copias de seguridad automáticas** (Supabase Pro o respaldo semanal automatizado).
- [ ] **Registro remoto de errores** (Sentry o similar) para enterarse de fallos en producción.
- [ ] **Ordenar el historial remoto de migraciones** en Supabase (mientras tanto, nunca usar `supabase db push` en producción).

### 2. Seguridad y privacidad (obligatorio)

- [ ] **Revisión de seguridad** de RLS, funciones y almacenamiento de fotos.
- [ ] **Eliminar mi cuenta** desde la app, con sus datos (Ley 1581 de protección de datos, Colombia).
- [ ] **Política de privacidad y términos** dentro de «Información de la app».
- [ ] **Verificación en dos pasos** en Vercel, GitHub y Supabase para la cuenta dueña.

### 3. Calidad y salida a producción

- [x] **Primera experiencia guiada**: guía rápida al entrar y repetible desde Ajustes → Ayuda.
- [x] **Accesibilidad AA** probada automáticamente con axe.
- [x] **Uso sin conexión** probado con copia local y cola de escritura.
- [x] **Finanzas y Mercado opcionales** por apartamento (Ajustes → Módulos).
- [ ] **Prueba de campo**: 2 a 4 semanas con hogares reales sin fallos graves.
- [ ] **Dominio propio** (opcional, ej. `roomiehub.app`).

En el código: al salir de beta, la entrada `1.0.0` en `src/config/changelog.ts` usa `channel: 'stable'` y la etiqueta «Beta» desaparece sola.

## Ideas para después

- Zonas o grupos dentro del hogar, con tareas asignadas por zona.
- Notificaciones solo a la zona o al responsable.
- Filtros por persona y zona en Tareas y Calendario.
- Puntos canjeables (las rachas ya existen desde la 0.7).
- Inventario de cosas compartidas.
