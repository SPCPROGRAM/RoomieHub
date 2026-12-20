# Hoja de ruta

## Hecho en v0.5.0 «Interfaz y Fuera de casa» (2026-12-19, en desarrollo)

- Colores por sección, colores por estado en los turnos (vencido, hoy, hecho).
- Nuevo inicio con anillo de progreso, mensaje de «qué te toca» y próxima tarea.
- Transiciones entre pantallas, entrada escalonada de listas, check animado y tachado que se dibuja.
- Confeti y vibración al terminar las tareas de la semana; números y barras animados.
- Hojas con resorte que se cierran deslizando hacia abajo; cargas con brillo (skeletons); estados vacíos animados.
- **Fuera de casa**: los turnos del ausente pasan al siguiente roomie en casa; al volver recupera los pendientes. (Sin compensación de turnos al volver: queda como idea.)

## Próxima: v0.6.0 «Convivencia» (pendiente)

1. **Recordar a un roomie**: botón en un turno pendiente que le manda una notificación push a quien le toca. Reutiliza la función `notify`.
2. **Tareas puntuales**: tareas de una sola vez («comprar bombillo», «llamar al plomero») con responsable y fecha límite, aparte de las recurrentes.
3. **Tablero del hogar**: clave del WiFi, reglas de la casa y avisos fijados.
4. **Compensar al volver**: quien estuvo fuera hace después los turnos que le cubrieron, para que la carga quede pareja.

Pendientes de interfaz:

- **Deslizar en un turno**: a la derecha para marcarlo hecho, a la izquierda para ver opciones (intercambiar, omitir).
- **Listas que se reacomodan** al reordenar la rotación, intercambiar o eliminar.
- **Estados vacíos con ilustraciones** y saludo según la hora.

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
