import type { TemplateSpec } from './template-specs';

const OPEN = {
  key: 'button_open',
  en: 'Open booking',
  de: 'Reservierung öffnen',
  path: '/reservations/{{reservation.id}}',
} as const;

/** The emails about changed, cancelled and ended bookings (added with booking changes, ATT-1572). */
export const CHANGE_TEMPLATE_SPECS = [
  {
    id: 'changed',
    label: { en: 'Booking changed', de: 'Reservierung geändert' },
    subject: { en: 'Booking changed: {resource}', de: 'Reservierung geändert: {resource}' },
    paragraphs: [
      [
        'body_holder',
        'You changed your booking of <strong>{resource}</strong>.',
        'Sie haben Ihre Reservierung von <strong>{resource}</strong> geändert.',
        'if:change.byHolder',
      ],
      [
        'body_manager',
        'A manager changed your booking of <strong>{resource}</strong>.',
        'Eine verwaltende Person hat Ihre Reservierung von <strong>{resource}</strong> geändert.',
        'if:change.byManager',
      ],
      [
        'body_approved',
        'The new time of your booking of <strong>{resource}</strong> was approved.',
        'Die neue Zeit Ihrer Reservierung von <strong>{resource}</strong> wurde genehmigt.',
        'if:change.approved',
      ],
      ['new_time', 'New time: <strong>{when}</strong>', 'Neue Zeit: <strong>{when}</strong>'],
      ['old_time', 'Before: {oldwhen}', 'Vorher: {oldwhen}'],
      ['comment', 'Comment: {creason}', 'Kommentar: {creason}', 'if:change.reason'],
      [
        'pending',
        'The booking still waits for approval.',
        'Die Reservierung wartet weiterhin auf Genehmigung.',
        'if:change.pending',
      ],
    ],
    buttons: [OPEN],
  },
  {
    id: 'change-requested',
    label: { en: 'Change request awaiting approval', de: 'Änderungsanfrage wartet auf Genehmigung' },
    subject: { en: 'Change request for {resource}', de: 'Änderungsanfrage für {resource}' },
    paragraphs: [
      [
        'body',
        '<strong>{holder}</strong> would like to change the booking of <strong>{resource}</strong>. Please approve or reject the change.',
        '<strong>{holder}</strong> möchte die Reservierung von <strong>{resource}</strong> ändern. Bitte genehmigen Sie die Änderung oder lehnen Sie sie ab.',
      ],
      ['new_time', 'Requested time: <strong>{newwhen}</strong>', 'Gewünschte Zeit: <strong>{newwhen}</strong>'],
      ['old_time', 'Current time: {when}', 'Aktuelle Zeit: {when}'],
      ['note', 'Note: {note}', 'Hinweis: {note}', 'if:reservation.note'],
    ],
    buttons: [{ key: 'button', en: 'Review requests', de: 'Anfragen prüfen', path: '/reservations/manage' }],
  },
  {
    id: 'change-refused',
    label: { en: 'Requested new time not accepted', de: 'Gewünschte neue Zeit nicht übernommen' },
    subject: { en: 'New time not accepted: {resource}', de: 'Neue Zeit nicht übernommen: {resource}' },
    paragraphs: [
      [
        'body_rejected',
        'The new time for your booking of <strong>{resource}</strong> ({newwhen}) was rejected.',
        'Die neue Zeit für Ihre Reservierung von <strong>{resource}</strong> ({newwhen}) wurde abgelehnt.',
        'if:change.rejected',
      ],
      [
        'body_expired',
        'Nobody decided on the new time for your booking of <strong>{resource}</strong> ({newwhen}) in time, so the request has expired.',
        'Über die neue Zeit für Ihre Reservierung von <strong>{resource}</strong> ({newwhen}) wurde nicht rechtzeitig entschieden, daher ist die Anfrage abgelaufen.',
        'if:change.expired',
      ],
      [
        'body_capacity',
        '<strong>{resource}</strong> now allows fewer parallel bookings, so the new time you asked for ({newwhen}) is no longer free.',
        'Für <strong>{resource}</strong> sind jetzt weniger parallele Buchungen möglich, daher ist die gewünschte neue Zeit ({newwhen}) nicht mehr frei.',
        'if:change.capacity',
      ],
      [
        'body_disabled',
        'Reservations were switched off for <strong>{resource}</strong>, so the new time you asked for ({newwhen}) is no longer possible.',
        'Reservierungen wurden für <strong>{resource}</strong> abgeschaltet, daher ist die gewünschte neue Zeit ({newwhen}) nicht mehr möglich.',
        'if:change.disabled',
      ],
      ['reason', 'Reason: {creason}', 'Grund: {creason}', 'if:change.reason'],
      [
        'unchanged',
        'Your booking stays as it was: <strong>{when}</strong>.',
        'Ihre Reservierung bleibt wie sie war: <strong>{when}</strong>.',
      ],
    ],
    buttons: [OPEN],
  },
  {
    id: 'maintenance-change-request',
    label: { en: 'Maintenance affects a requested new time', de: 'Wartung betrifft eine gewünschte neue Zeit' },
    subject: {
      en: 'Maintenance at the requested time: {resource}',
      de: 'Wartung zur gewünschten neuen Zeit: {resource}',
    },
    paragraphs: [
      [
        'body_until',
        '<strong>{resource}</strong> is in maintenance from {mstart} until {mend}.',
        '<strong>{resource}</strong> befindet sich ab {mstart} bis {mend} in Wartung.',
        'if:maintenance.hasEnd',
      ],
      [
        'body_open_end',
        '<strong>{resource}</strong> is in maintenance from {mstart} (no end announced yet).',
        '<strong>{resource}</strong> befindet sich ab {mstart} (noch ohne angekündigtes Ende) in Wartung.',
        'unless:maintenance.hasEnd',
      ],
      [
        // A new key: installs keep the German text of the paragraph it replaces, which said "cannot be approved".
        'requested_warning',
        'The new time you asked for ({newwhen}) overlaps it. The request can still be approved, but the machine may not be usable then.',
        'Die gewünschte neue Zeit ({newwhen}) überschneidet sich damit. Die Anfrage kann trotzdem genehmigt werden, die Maschine ist dann aber möglicherweise nicht nutzbar.',
      ],
      [
        'unchanged',
        'Your booking stays as it was: <strong>{when}</strong>.',
        'Ihre Reservierung bleibt wie sie war: <strong>{when}</strong>.',
      ],
    ],
    buttons: [OPEN],
    // Until maintenance only warned, the request could not be approved.
    retired: {
      requested_warning: [
        'requested',
        'The new time you asked for ({newwhen}) overlaps it and cannot be approved. Please choose another time.',
        'Die gewünschte neue Zeit ({newwhen}) überschneidet sich damit und kann nicht genehmigt werden. Bitte wählen Sie eine andere Zeit.',
      ],
    },
  },
  {
    id: 'cancelled-by-holder',
    label: { en: 'Booking cancelled by the holder', de: 'Reservierung selbst storniert' },
    subject: { en: 'Booking cancelled: {resource}', de: 'Reservierung storniert: {resource}' },
    paragraphs: [
      [
        'body',
        'You cancelled your booking of <strong>{resource}</strong> ({when}).',
        'Sie haben Ihre Reservierung von <strong>{resource}</strong> ({when}) storniert.',
      ],
      [
        'not_you',
        'Was this not you? Then please contact the people who run your workshop: somebody may be using your account or your card.',
        'Waren Sie das nicht? Dann melden Sie sich bitte bei den Verantwortlichen Ihrer Werkstatt: Möglicherweise nutzt jemand Ihr Konto oder Ihre Karte.',
      ],
    ],
    buttons: [OPEN],
  },
  {
    id: 'ended-by-holder',
    label: { en: 'Running booking ended by the holder', de: 'Laufende Reservierung selbst beendet' },
    subject: { en: 'Booking ended: {resource}', de: 'Reservierung beendet: {resource}' },
    paragraphs: [
      [
        'body',
        'You ended your booking of <strong>{resource}</strong> at {end}. The rest of the time is free again.',
        'Sie haben Ihre Reservierung von <strong>{resource}</strong> um {end} beendet. Die restliche Zeit ist wieder frei.',
      ],
    ],
    buttons: [OPEN],
  },
] as const satisfies readonly TemplateSpec[];
