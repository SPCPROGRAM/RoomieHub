/**
 * Release notes shown in "Información de la app → ¿Qué hay de nuevo?".
 * Add new versions at the TOP; the first entry is the current app version.
 * Write for the roomies: only changes they can notice. Fold quick follow-up fixes into the
 * release they belong to, and leave out internal fixes (permissions, credits, refactors).
 */
export type ReleaseItemKind = 'feature' | 'improvement' | 'fix';

export interface Release {
  version: string;
  date: string; // YYYY-MM-DD
  channel: 'beta' | 'stable';
  /** Kind of each bullet (same index as `changes.es` / `changes.en`); defaults to 'feature'. */
  kinds?: readonly ReleaseItemKind[];
  changes: { es: string[]; en: string[] };
}

export const RELEASE_KIND_PILL: Record<ReleaseItemKind, string> = {
  feature: 'bg-emerald-500/12 text-emerald-700 ring-1 ring-inset ring-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/20',
  improvement: 'bg-violet-500/12 text-violet-700 ring-1 ring-inset ring-violet-500/20 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/20',
  fix: 'bg-sky-500/12 text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/20',
};

const RELEASE_KIND_ORDER: Record<ReleaseItemKind, number> = {
  feature: 0,
  improvement: 1,
  fix: 2,
};

export function releaseEntries(release: Release, language: 'es' | 'en'): { kind: ReleaseItemKind; text: string }[] {
  return release.changes[language]
    .map((text, i) => ({ kind: release.kinds?.[i] ?? 'feature', text }))
    .sort((a, b) => RELEASE_KIND_ORDER[a.kind] - RELEASE_KIND_ORDER[b.kind]);
}

export const CREDITS = {
  author: 'SPC Labs (Sebastián Prieto)',
  github: 'https://github.com/SPCPROGRAM',
};

export const CHANGELOG: Release[] = [
  {
    version: '0.8.0',
    date: '2027-01-07',
    channel: 'beta',
    kinds: ['feature', 'feature', 'feature', 'feature', 'improvement', 'improvement', 'improvement', 'improvement', 'fix'],
    changes: {
      es: [
        'Inicio renovado: encabezado verde esmeralda con tu anillo de progreso y fila de roomies en vivo (en casa o «Ausente»), más la tarjeta protagonista «Tu turno hoy» con botón directo para marcar hecha o pedir cambio.',
        'Barra inferior renovada con botón central «+» de acciones rápidas y menú «Hogar», eliminando el botón flotante que tapaba tarjetas en el celular; además puedes cambiar de apartamento tocando el nombre en la barra superior.',
        'Cambios de turno con confirmación y motivo: al pedir cambio eliges a uno o varios roomies y explicas por qué; les llega notificación y aviso en Inicio. Quien acepte primero cierra el cambio y al resto le desaparece.',
        'Turnos más claros: tira semanal horizontal para filtrar por día, filtros «Fijas» y «Rotativas» y botones visibles «Hecho» y «Pedir cambio» directo en cada tarjeta.',
        'Ajustes reorganizados por secciones: tarjeta resumen arriba (miembros, tareas activas y saldo) y sub-pantallas limpias para Miembros, Reglas y rotaciones, Módulos y categorías en chips, Notificaciones, Perfil y Zona de peligro.',
        'Finanzas más claras: tarjeta «Balance general» con desglose persona a persona, botón «Saldar cuentas» y lista de gastos mostrando entre cuántos se dividió y cuánto toca a cada uno.',
        'Crear una tarea es más rápido: categoría, esfuerzo, descripción y pasos quedan guardados en «Opciones avanzadas».',
        'Mercado más cómodo con una sola mano: «Estoy en la tienda» pasa a primer plano y basta tocar un producto para editarlo o eliminarlo.',
        'Más rápida al abrir e iniciar sesión (descarga menos datos en el celular) y fechas siempre en la hora de la casa, incluso si estás de viaje.',
      ],
      en: [
        'Refreshed Home: signature emerald hero with your progress ring and live roomie status (home or “Away”), plus a focused “Your turn today” card with one-tap complete and swap actions.',
        'Redesigned bottom bar with a centered “+” quick-action button and “House” hub, removing the floating button that covered cards on phones; plus one-tap apartment switching from the top bar.',
        'Turn swaps with confirmation and reason: when requesting a swap you can pick one or more roomies and explain why; they receive a push notification and a Home banner. Whoever accepts first completes the swap and it disappears for the rest.',
        'Clearer turns: interactive 7-day strip to filter by day, “Fixed” and “Rotating” filter pills, and visible “Done” and “Swap” buttons right on each card.',
        'Reorganized Settings: top summary card (members, active chores and balance) and clean sub-screens for Members, Rules & rotation, Modules & chip categories, Notifications, Profile and Danger zone.',
        'Clearer finances: “General balance” summary card with person-by-person breakdown, “Settle up” button, and expense rows showing split count and per-person share.',
        'Creating a chore is faster: category, effort, description and steps are tucked under “More options”.',
        'One-handed grocery list: “I’m at the store” moves up front, and tapping any item opens edit and delete.',
        'Faster sign-in and first load on mobile, plus dates always aligned to the household’s time zone even when you travel.',
      ],
    },
  },
  {
    version: '0.7.1',
    date: '2027-01-01',
    channel: 'beta',
    kinds: ['feature', 'improvement', 'fix'],
    changes: {
      es: [
        'Favores más claros: toca «quién te debe turnos» en Inicio o en Estadísticas para ver exactamente qué tareas, qué fechas y por qué cuentan, y perdona uno o todos («Quedar a mano») con un toque.',
        'Ofrecer y tomar turnos ahora es más fácil de encontrar: «Ofrecer turno» aparece directo en el menú ⋮ de tus tareas y los turnos ofrecidos por otros se destacan arriba de la semana con el botón «Tomar este turno».',
        'Al marcar como hecha una tarea asignada a otra persona, la app te pregunta si la hizo esa persona (no suma favor) o si la hiciste tú de favor.',
      ],
      en: [
        'Clearer favors: tap any owed turns on Home or in Statistics to see which chores, dates and reasons created the balance, and forgive one or all (“Call it even”) in one tap.',
        'Offering and taking turns is now easier to find: “Offer turn” appears right in your turn’s ⋮ menu, and turns offered by others stand out at the top of the week with a “Take this turn” button.',
        'When marking someone else’s turn as done, the app asks whether they did it (no favor) or you did it as a favor.',
      ],
    },
  },
  {
    version: '0.7.0',
    date: '2026-12-31',
    channel: 'beta',
    kinds: ['feature', 'feature', 'feature', 'feature', 'feature', 'feature', 'feature', 'feature', 'feature', 'improvement', 'improvement', 'improvement'],
    changes: {
      es: [
        'Ahora puedes marcar una tarea con hora exacta: con el botón «Marcar tarea» dices qué, cuándo y quién («Trapear hoy a las 6:00 p. m.»). Te llega un aviso a esa hora y, si cubre un turno de la semana, al marcarla hecha ese turno queda cerrado.',
        'Guía rápida de bienvenida la primera vez que entras. La puedes repetir en Ajustes → Ayuda, donde también hay preguntas frecuentes.',
        'Finanzas y Mercado ahora son opcionales: el propietario o un administrador los enciende o apaga en Ajustes → Módulos. Apagarlos no borra nada.',
        'Finanzas: divide un gasto por montos, por porcentajes o por partes; gastos que se repiten solos (arriendo, internet); los pagos los confirma quien recibe; foto del recibo, presupuesto por categoría y exportar el mes a CSV o PDF.',
        'Mercado: agrega varias cosas en una línea o dictándolas («leche x2, arroz»), sugerencias de lo que compras seguido, modo «estoy en la tienda», convertir la compra en un gasto dividido y plantillas de listas.',
        'Turnos más justos: ves quién te debe un turno, un reparto que equilibra la carga y un resumen de tu semana el domingo.',
        'Hogares grandes: varios administradores, ofrecer o tomar un turno, pasos por tarea, foto al completarla y comentarios con reacciones.',
        'Funciona sin conexión: abre al instante con lo último que viste y puedes marcar turnos, tareas y la lista del mercado; se envía solo al volver la señal. Los cambios de los demás aparecen al momento.',
        'Historial de tareas con buscador y rango de fechas, para exportarlo a CSV o PDF. El catálogo de tareas también tiene buscador.',
        'En Android, mantén presionado el ícono para ir directo a «Marcar tarea», «Mis tareas de hoy» o «Reportar daño».',
        'Al crear un apartamento puedes empezar con las tareas típicas: Cocina, Baños y Basura.',
        'Más bonita y nítida: letra nueva, botones más fáciles de tocar en el celular, pantallas vacías ilustradas, gráficas con colores aptos para daltonismo y vista en tabla, barra del celular del color del tema e interruptor de vibración en Ajustes.',
      ],
      en: [
        'You can now mark a task for an exact time: with the “Mark task” button you say what, when and who (“Mop today at 6:00 p.m.”). You get a notification at that time and, if it covers a turn of the week, marking it done closes that turn.',
        'A quick welcome guide the first time you come in. You can replay it in Settings → Help, which also has short FAQs.',
        'Finances and Groceries are now optional: the owner or an admin turns them on or off in Settings → Modules. Turning them off deletes nothing.',
        'Finances: split an expense by amounts, percentages or shares; expenses that repeat on their own (rent, internet); payments are confirmed by whoever receives them; receipt photo, budget per category and export the month to CSV or PDF.',
        'Groceries: add several things in one line or by voice (“milk x2, rice”), suggestions of what you buy often, “I’m at the store” mode, turn a purchase into a split expense, and list templates.',
        'Fairer turns: see who owes you a turn, a split that balances the load, and a summary of your week on Sunday.',
        'Big households: several admins, offer or take a turn, steps per chore, a photo when you complete it, and comments with reactions.',
        'Works offline: it opens instantly with the last thing you saw, and you can mark turns, tasks and the grocery list; it is sent by itself when you are back online. Other people’s changes show up right away.',
        'Chore history with search and a date range, to export to CSV or PDF. The chore catalog has a search box too.',
        'On Android, long-press the icon to go straight to “Mark task”, “My tasks today” or “Report damage”.',
        'When you create an apartment you can start with the typical chores: Kitchen, Bathrooms and Trash.',
        'Nicer and sharper: a new font, buttons that are easier to tap on phones, illustrated empty screens, colour-blind friendly charts with a table view, the phone’s status bar in the theme colour, and a vibration switch in Settings.',
      ],
    },
  },
  {
    version: '0.6.1',
    date: '2026-12-28',
    channel: 'beta',
    kinds: ['feature', 'fix', 'fix'],
    changes: {
      es: [
        'Modo «Solo en casa» y «Apto vacío»: cuando todos los demás están fuera de viaje, la app te avisa hasta qué día quedas solo (o si nadie está en casa) y te deja omitir o restaurar los turnos de esos días con un toque.',
        'En los días en que estás solo, los turnos muestran «Solo en casa» en lugar de «Cubre a …» y ya no generan deuda en «Compensar al volver».',
        'Sin avisos falsos de repetición por viajes, sin opciones de intercambio ni ofrecimiento cuando no hay nadie más en casa y etiqueta «Fuera» junto a los roomies ausentes en la carga semanal.',
      ],
      en: [
        '“Home alone” and “Empty house” mode: when everyone else is away, the app tells you until when you are on your own (or when nobody is home) and lets you skip or restore those days’ turns in one tap.',
        'On home-alone days, turns show “Home alone” instead of “Covers for …” and no longer count as debt in “Make up for covered turns”.',
        'No false repetition alerts caused by trips, swap/offer actions hidden when nobody else is home, and an “Away” tag next to absent roomies in the weekly workload card.',
      ],
    },
  },
  {
    version: '0.6.0',
    date: '2026-12-25',
    channel: 'beta',
    kinds: ['feature', 'feature', 'feature', 'feature', 'feature', 'improvement', 'improvement'],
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
    kinds: ['feature', 'feature', 'improvement', 'improvement', 'improvement', 'improvement'],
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
    kinds: ['feature', 'feature', 'feature', 'improvement'],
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
    kinds: ['feature', 'feature', 'feature', 'improvement', 'improvement', 'fix'],
    changes: {
      es: [
        'Nueva frecuencia «Días específicos», con atajo «Día por medio (L · X · V)».',
        'Nuevas formas de repartir: «Rota cada vez» (ideal para cocinar), «Rota cada semana» o «Persona fija», con vista previa de quién hace qué esta semana.',
        'Fotos en los reportes de daños: toma la foto con la cámara sin salir de la app o elígela de la galería.',
        'Editar y eliminar tareas desde cada turno. Una tarea creada por error se borra del todo; si ya tenía historial, lo hecho se conserva.',
        'Los turnos omitidos se marcan claramente como «Omitida».',
        'Los reportes de daños se guardan como borrador, y bloquear el teléfono o volver a la app ya no borra lo que estabas escribiendo.',
      ],
      en: [
        'New “Specific days” frequency, with an “Every other day (M · W · F)” shortcut.',
        'New ways to share chores: “Rotates every time” (great for cooking), “Rotates every week” or “Fixed person”, with a preview of who does what this week.',
        'Photos in damage reports: take the photo with the camera without leaving the app, or choose it from the gallery.',
        'Edit and delete chores from each turn. A chore created by mistake is fully removed; if it already had history, completed turns are kept.',
        'Skipped turns are clearly labelled “Skipped”.',
        'Damage reports are saved as a draft, and locking the phone or returning to the app no longer erases what you were typing.',
      ],
    },
  },
  {
    version: '0.2',
    date: '2026-11-25',
    channel: 'beta',
    kinds: ['feature', 'feature', 'feature', 'improvement', 'improvement'],
    changes: {
      es: [
        'Notificaciones en el celular: tus tareas a las 7:00 a. m., un recordatorio a las 8:00 p. m. si algo sigue pendiente y un aviso cuando se reporta un daño. Se configuran en Ajustes.',
        'Nuevo inicio con tus tareas pendientes, las vencidas y los próximos eventos.',
        'Nueva sección «Información de la app» con esta lista de novedades.',
        'Acceso rápido «Nueva tarea» desde el inicio y desde el icono de la app.',
        'Enfoque en tareas y orden: Finanzas y Mercado quedan ocultos por ahora.',
      ],
      en: [
        'Phone notifications: your chores at 7:00 a.m., a reminder at 8:00 p.m. if something is still pending, and an alert when damage is reported. Configure them in Settings.',
        'New home screen with your pending and overdue chores and upcoming events.',
        'New “About the app” section with this list of what’s new.',
        '“New chore” quick action on the home screen and the app icon.',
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
