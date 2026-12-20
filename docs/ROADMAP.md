# Hoja de ruta

## Hecho en v0.5.0 «Interfaz y Fuera de casa» (publicada el 2026-12-19)

- Colores por sección, colores por estado en los turnos (vencido, hoy, hecho).
- Nuevo inicio con anillo de progreso, mensaje de «qué te toca» y próxima tarea.
- Transiciones entre pantallas, entrada escalonada de listas, check animado y tachado que se dibuja.
- Confeti y vibración al terminar las tareas de la semana; números y barras animados.
- Hojas con resorte que se cierran deslizando hacia abajo; cargas con brillo (skeletons); estados vacíos animados.
- **Fuera de casa**: los turnos del ausente pasan al siguiente roomie en casa; al volver recupera los pendientes. (Sin compensación de turnos al volver: queda como idea.)

## Próxima: v0.6.0 «Convivencia» (pendiente)

Objetivo: que la app ayude a hablar menos de las tareas. Los avisos los da la app, no un roomie.

Se construye en este orden: cada punto se puede publicar solo, y los últimos son los más grandes.

### 1. Recordar a un roomie

- En un turno pendiente de otra persona, en el menú ⋮ aparece **«Recordarle»**. Le llega una notificación push: «Valentina te recuerda: Limpiar baño (vence hoy)».
- **Límite: un recordatorio por turno al día.** Así no se vuelve acoso. Si ya se envió, el botón muestra «Recordado hoy».
- Quien recibe el aviso puede apagarlo en sus ajustes de notificaciones (nuevo interruptor «Recordatorios de roomies»).
- Base de datos: tabla `chore_nudges` (turno, quién envía, fecha) con RLS de miembros. Un trigger llama a `notify` con `{"job":"nudge"}`, igual que con los daños, y el registro de envíos evita los duplicados.

### 2. Avisar a quien cubre

- Cuando alguien marca «Fuera de casa» y un turno pasa a otra persona, esa persona recibe una push: «Cubres a Mateo: Limpiar baño (sáb 19)».
- Va por la misma vía que los recordatorios (`{"job":"cover"}`), con su propio interruptor de notificaciones.

### 3. Tareas puntuales

- Tareas de una sola vez («comprar bombillo», «llamar al plomero») con responsable y fecha límite.
- Se hacen como una **nueva frecuencia «Una vez»** en las tareas que ya existen, no como un módulo aparte. Así salen solas en «Esta semana», en el inicio, en el calendario y en los avisos diarios. Al terminarlas pasan al historial y no se repiten.
- El formulario de tarea se simplifica para «Una vez»: sin rotación ni días; solo responsable y fecha.
- Base de datos: agregar el valor `once` a la frecuencia y una fecha `due_on`. La generación de turnos crea un solo turno.

### 4. Tablero del hogar

- Nueva sección **«Hogar»**, en «Más» en celular, con tarjetas fijadas:
  - **WiFi** (red y clave, con botón para copiar);
  - **reglas de la casa**;
  - **contactos útiles** (arrendador, administración, plomero);
  - **avisos** («el martes cortan el agua»), con fecha de vencimiento opcional.
- Cualquier roomie puede crear avisos. Solo el administrador edita o borra lo de los demás.
- Base de datos: tabla `house_notes` (tipo, título, contenido, fijada, vence, autor) con RLS de miembros y en tiempo real.

### 5. Compensar al volver

- Al terminar una ausencia, la app propone: «Valentina y Sofía te cubrieron 3 turnos. ¿Los devuelves?».
- Si acepta, sus próximos turnos pendientes absorben los de quienes lo cubrieron, hasta emparejar la cuenta. Nunca toca turnos hechos ni intercambios ya pactados.
- Es **opcional y por hogar**: un ajuste del administrador, «Compensar turnos cubiertos», apagado por defecto.
- Es lo más delicado de la versión: se apoya en `original_assignee_id` y en lo hecho en «Fuera de casa». Se puede mover a la v0.7 si se alarga.

### Pendientes de interfaz (si queda tiempo)

- **Deslizar en un turno**: a la derecha para marcarlo hecho, a la izquierda para ver opciones (intercambiar, omitir).
- **Listas que se reacomodan** con animación al reordenar la rotación, intercambiar o eliminar.
- **Estados vacíos con ilustraciones** y saludo según la hora («Buenos días», «Buenas noches»).

### Antes de publicar la v0.6.0

- [ ] Migraciones probadas en PGlite y aplicadas a producción **antes** de publicar la app (`db query --file`, nunca `db push`).
- [ ] Las push nuevas probadas en un celular real (Android instalado y navegador).
- [ ] Prueba de punta a punta de los menús ⋮ de los turnos y de los nuevos formularios, en celular y en computador.
- [ ] Entrada en el registro de cambios y release en GitHub.

## Luego: v1.0 «Estable» — salir de beta (elegida el 2026-12-12, pendiente)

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
