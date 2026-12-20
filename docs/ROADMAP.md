# Hoja de ruta

## Hecho en v0.5.0 «Interfaz y Fuera de casa» (publicada el 2026-12-19)

- Colores por sección, colores por estado en los turnos (vencido, hoy, hecho).
- Nuevo inicio con anillo de progreso, mensaje de «qué te toca» y próxima tarea.
- Transiciones entre pantallas, entrada escalonada de listas, check animado y tachado que se dibuja.
- Confeti y vibración al terminar las tareas de la semana; números y barras animados.
- Hojas con resorte que se cierran deslizando hacia abajo; cargas con brillo (skeletons); estados vacíos animados.
- **Fuera de casa**: los turnos del ausente pasan al siguiente roomie en casa; al volver recupera los pendientes. (Sin compensación de turnos al volver: queda como idea.)

## Hecho en v0.6.0 «Convivencia» (lista el 2026-12-20, sale el 2026-12-25 a las 6:00 a. m.)

- **Recordar a un roomie**: «Recordarle» en el menú ⋮ de un turno pendiente de otra persona; un recordatorio por turno al día (lo impone la base de datos con `nudge_assignment()`).
- **Avisar a quien cubre**: push a quien asume turnos de alguien fuera de casa, también cuando la semana se genera sola con alguien fuera (`notify_cover()`; cada turno se avisa una vez por persona).
- **Tareas puntuales**: frecuencia «Una vez» con responsable y fecha; su turno se crea al guardarla y, si se atrasa, sigue en «Esta semana» hasta que se haga.
- **Tablero del hogar**: sección «Tablero» con WiFi (copiar clave), reglas, contactos (botón para llamar) y avisos con fecha; los avisos vigentes salen en el inicio.
- **Compensar al volver**: opcional por hogar (Rotación → «Compensar turnos cubiertos», solo el administrador). Quien vuelve toma un turno próximo de cada persona que le cubrió uno; los devueltos quedan como intercambios y no se deshacen solos.
- Deslizar un turno en el celular (derecha: hecho; izquierda: opciones) y saludo según la hora.
- Interruptores nuevos en Notificaciones: «Recordatorios de roomies» y «Turnos que cubres».

Quedó para después: **listas que se reacomodan con animación** y **estados vacíos con ilustraciones**.

Publicación programada: la base de datos y la función `notify` se actualizaron antes (no cambian nada para la v0.5). La app quedó construida en Vercel sin activar y la acción de GitHub `scheduled-release` la activa el 25 a las 11:00 UTC (6:00 a. m. en Bogotá), une la rama `feature/convivencia` a `main` y crea el release.

## Próxima: v1.0 «Estable» — salir de beta (elegida el 2026-12-12, pendiente)

Salir de beta depende de la confianza, no de agregar funciones.

### 1. Que no se caiga ni se pierdan datos (obligatorio)

- **Copias de seguridad**: pasar Supabase al plan Pro (~25 USD/mes, copias diarias y sin pausa por inactividad) o, como mínimo, automatizar una copia semanal.
- **Registro de errores** (Sentry o similar) para enterarse de los fallos antes que los usuarios.
- **Pruebas automáticas en cada `git push`** (GitHub Actions): tipos, lint, pruebas y pruebas de punta a punta.
- **Ordenar el historial de migraciones** en Supabase para dejar de aplicarlas a mano (hoy no hay historial remoto: nunca usar `supabase db push` hasta arreglarlo).

### 2. Seguridad y privacidad (obligatorio)

- **Revisión de seguridad** de RLS, funciones y almacenamiento de fotos.
- **Eliminar mi cuenta** desde la app, con sus datos (Ley 1581 de protección de datos, Colombia).
- **Política de privacidad y términos** en una página dentro de «Información de la app».
- **Verificación en dos pasos** en Vercel, GitHub y Supabase para la cuenta dueña.

### 3. Calidad para cualquier usuario (muy recomendable)

- **Primera experiencia guiada**: recorrido corto al crear el apartamento.
- **Accesibilidad**: lectores de pantalla, contraste y tamaños.
- **Rendimiento**: carga rápida en celulares de gama media y uso sin conexión probado.
- **Prueba de campo**: 2 a 4 semanas con un par de hogares reales sin errores graves.

### 4. Decisiones pendientes (a resolver antes de la v1.0)

- [ ] **Finanzas y Mercado**: ¿salen en la 1.0 o siguen ocultos? Lo que salga debe estar pulido.
- [ ] **Dominio propio** (ej. `roomiehub.app`) en lugar de `roomiehub-drab.vercel.app`.
- [ ] **Play Store**: opcional; hoy es instalable desde el navegador.

### Criterio para quitar el «Beta»

La v1.0 sale cuando se cumplen todos estos puntos:

- [ ] Copias de seguridad automáticas.
- [ ] Registro de errores y pruebas automáticas en cada cambio.
- [ ] Eliminar cuenta y política de privacidad.
- [ ] El hogar de prueba pasa unas semanas sin fallos graves.

En el código: la entrada de la v1.0 en `src/config/changelog.ts` usa `channel: 'stable'` y la etiqueta «Beta» desaparece sola.

## Ideas para después

- Co-administradores (rol `admin` además del dueño).
- Zonas o grupos dentro del hogar, con tareas asignadas por zona.
- Notificaciones solo a la zona o al responsable.
- Filtros por persona y zona en Tareas y Calendario.
- Foto como prueba de tarea hecha, reacciones y comentarios, rachas y puntos.
- Tareas con peso en la rotación, resumen semanal por notificación.
- Reactivar Finanzas por partes (servicios del mes) e inventario de cosas compartidas.
