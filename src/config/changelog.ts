/**
 * Release notes shown in "Información de la app → ¿Qué hay de nuevo?".
 * Add new versions at the TOP; the first entry is the current app version.
 * Write for the roomies: only changes they can notice. Fold quick follow-up fixes into the
 * release they belong to, and leave out internal fixes (permissions, credits, refactors).
 */
export interface Release {
  version: string;
  date: string; // YYYY-MM-DD
  channel: 'beta' | 'stable';
  changes: { es: string[]; en: string[] };
}

export const CREDITS = {
  author: 'Skain_Dev',
  realName: 'Sebastian Prieto',
  github: 'https://github.com/SPCPROGRAM',
  coDeveloper: 'Claude (Anthropic)',
};

export const CHANGELOG: Release[] = [
  {
    version: '0.6.0',
    date: '2026-12-25',
    channel: 'beta',
    changes: {
      es: [
        'Recordar a un roomie: en el menú ⋮ de un turno pendiente de otra persona, «Recordarle» le manda una notificación. Una vez por turno al día, para que no se vuelva cansón.',
        'Si alguien está fuera de casa, a quien le toca cubrirlo le llega una notificación con los turnos que asume.',
        'Tareas puntuales: encargos de una sola vez («comprar bombillo», «llamar al plomero») con responsable y fecha. Salen en la semana, en el inicio y en el calendario, y no se repiten.',
        'Tablero del hogar: la clave del WiFi para copiar con un toque, las reglas de la casa, contactos útiles y avisos con fecha. Los avisos vigentes también salen en el inicio.',
        'Compensar al volver (opcional): si el administrador lo activa en Rotación, quien estuvo fuera puede devolver los turnos que le cubrieron.',
        'En el celular, desliza un turno a la derecha para marcarlo hecho o a la izquierda para ver sus opciones.',
        'El inicio te saluda según la hora del día.',
      ],
      en: [
        'Remind a roomie: in the ⋮ menu of someone else’s pending turn, “Remind” sends them a notification. Once per turn a day, so it never gets annoying.',
        'When someone is away, whoever covers for them gets a notification with the turns they take over.',
        'One-off tasks: errands that happen once (“buy a light bulb”, “call the plumber”) with a person and a date. They show up in the week, on the home screen and in the calendar, and don’t repeat.',
        'House board: the WiFi password to copy with one tap, house rules, useful contacts and notices with an end date. Current notices also show on the home screen.',
        'Make up for covered turns (optional): if the admin turns it on in Rotation, whoever was away can give back the turns others covered.',
        'On phones, swipe a turn right to mark it done, or left to see its options.',
        'The home screen greets you according to the time of day.',
      ],
    },
  },
  {
    version: '0.5.0',
    date: '2026-12-19',
    channel: 'beta',
    changes: {
      es: [
        'Fuera de casa: avisa cuándo no vas a estar y tus turnos pasan solos al siguiente roomie. Al volver recuperas los que sigan pendientes, y el turno muestra «Cubre a …».',
        'Nuevo inicio: tu semana en un anillo de progreso, un mensaje que te dice qué te toca hoy y tu próxima tarea para marcarla con un toque.',
        'Cada sección tiene su color (Tareas, Calendario, Daños, Estadísticas…) para que siempre sepas dónde estás.',
        'Los turnos se ven por estado: vencidos en rojo, los de hoy en ámbar y los hechos en verde.',
        'Animaciones: transiciones entre pantallas, check animado al completar, confeti y vibración cuando terminas todas tus tareas de la semana.',
        'Los formularios suben con suavidad y en el celular se cierran deslizándolos hacia abajo.',
      ],
      en: [
        'Away from home: say when you won’t be around and your turns go to the next roomie by themselves. When you’re back you get the ones still pending, and the turn shows “Covers for …”.',
        'New home screen: your week in a progress ring, a message telling you what’s up today and your next chore, ready to tick off with one tap.',
        'Each section has its own colour (Chores, Calendar, Repairs, Statistics…) so you always know where you are.',
        'Turns show their state at a glance: overdue in red, today’s in amber and done in green.',
        'Animations: screen transitions, an animated check when completing, confetti and a vibration when you finish all your chores for the week.',
        'Forms slide up smoothly and, on phones, close by swiping them down.',
      ],
    },
  },
  {
    version: '0.4.0',
    date: '2026-12-12',
    channel: 'beta',
    changes: {
      es: [
        'Más roomies: un apartamento puede tener hasta 20 integrantes. El administrador lo ajusta en Ajustes → Apartamento.',
        'Invitaciones a tu medida: elige para cuántas personas sirve y cuánto dura (1 a 30 días).',
        '«¿Quiénes participan?» en cada tarea: haz que una tarea rote solo entre algunas personas (por ejemplo, el baño de arriba solo entre quienes lo usan).',
        '12 colores para los integrantes; quien se une recibe un color que nadie más del apartamento tiene.',
      ],
      en: [
        'More roomies: an apartment can have up to 20 members. The admin sets it in Settings → Apartment.',
        'Flexible invitations: choose how many people it works for and how long it lasts (1 to 30 days).',
        '“Who takes part?” on each chore: make a chore rotate among only some people (e.g. the upstairs bathroom only among those who use it).',
        '12 member colours; whoever joins gets a colour nobody else in the apartment has.',
      ],
    },
  },
  {
    version: '0.3',
    date: '2026-11-26',
    channel: 'beta',
    changes: {
      es: [
        'Nueva frecuencia «Días específicos», con atajo «Día por medio (L · X · V)».',
        'Nuevas formas de repartir: «Rota cada vez» (ideal para cocinar), «Rota cada semana» o «Persona fija», con vista previa de quién hace qué esta semana.',
        'Editar y eliminar tareas desde cada turno. Una tarea creada por error se borra del todo; si ya tenía historial, lo hecho se conserva.',
        'Los turnos omitidos se marcan claramente como «Omitida».',
        'Fotos en los reportes de daños: toma la foto con la cámara sin salir de la app o elígela de la galería.',
        'Los reportes de daños se guardan como borrador, y bloquear el teléfono o volver a la app ya no borra lo que estabas escribiendo.',
      ],
      en: [
        'New “Specific days” frequency, with an “Every other day (M · W · F)” shortcut.',
        'New ways to share chores: “Rotates every time” (great for cooking), “Rotates every week” or “Fixed person”, with a preview of who does what this week.',
        'Edit and delete chores from each turn. A chore created by mistake is fully removed; if it already had history, completed turns are kept.',
        'Skipped turns are clearly labelled “Skipped”.',
        'Photos in damage reports: take the photo with the camera without leaving the app, or choose it from the gallery.',
        'Damage reports are saved as a draft, and locking the phone or returning to the app no longer erases what you were typing.',
      ],
    },
  },
  {
    version: '0.2',
    date: '2026-11-25',
    channel: 'beta',
    changes: {
      es: [
        'Notificaciones en el celular: tus tareas a las 7:00 a. m., un recordatorio a las 8:00 p. m. si algo sigue pendiente y un aviso cuando se reporta un daño. Se configuran en Ajustes.',
        'Nuevo inicio con tus tareas pendientes, las vencidas y los próximos eventos.',
        'Acceso rápido «Nueva tarea» desde el inicio y desde el icono de la app.',
        'Nueva sección «Información de la app» con esta lista de novedades.',
        'Enfoque en tareas y orden: Finanzas y Mercado quedan ocultos por ahora.',
      ],
      en: [
        'Phone notifications: your chores at 7:00 a.m., a reminder at 8:00 p.m. if something is still pending, and an alert when damage is reported. Configure them in Settings.',
        'New home screen with your pending and overdue chores and upcoming events.',
        '“New chore” quick action on the home screen and the app icon.',
        'New “About the app” section with this list of what’s new.',
        'Focus on chores and order: Finances and Groceries are hidden for now.',
      ],
    },
  },
  {
    version: '0.1',
    date: '2026-11-24',
    channel: 'beta',
    changes: {
      es: [
        'Primera versión de RoomieHub.',
        'Tareas con rotación automática y justa, intercambios de turno e historial.',
        'Calendario mensual y semanal con eventos y recordatorios.',
        'Reportes de daños con fotos, estados y responsable.',
        'Estadísticas de cumplimiento y actividad del hogar.',
        'Invitaciones por código o enlace, modo claro y oscuro, español e inglés.',
        'Instalable en Android como aplicación.',
      ],
      en: [
        'First release of RoomieHub.',
        'Chores with fair automatic rotation, turn swaps and history.',
        'Monthly and weekly calendar with events and reminders.',
        'Damage reports with photos, status and owner.',
        'Household compliance and activity statistics.',
        'Invitations by code or link, light and dark mode, Spanish and English.',
        'Installable on Android as an app.',
      ],
    },
  },
];

export const CURRENT_RELEASE = CHANGELOG[0]!;
export const APP_VERSION = `${CURRENT_RELEASE.version}${CURRENT_RELEASE.channel === 'beta' ? '-beta' : ''}`;
