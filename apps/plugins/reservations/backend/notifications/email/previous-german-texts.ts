/**
 * The informal German texts ("du") the plugin shipped before ATT-1524, by template id and text key. They only
 * serve `previousTranslations`: a stored translation that still equals one of them (nobody edited it) moves to the
 * current formal text. Do not edit; new wording changes go into the template specs.
 */
export const PREVIOUS_GERMAN_TEXTS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  'pending-approval': {
    body: [
      '<strong>{holder}</strong> möchte <strong>{resource}</strong> für {when} reservieren. Bitte genehmige oder lehne die Anfrage ab.',
    ],
  },
  confirmed: {
    body: ['Deine Reservierung von <strong>{resource}</strong> für {when} ist bestätigt.'],
    body_approved: ['Deine Reservierung von <strong>{resource}</strong> für {when} wurde genehmigt.'],
    check_in_off: [
      'Ein Check-in ist nicht erforderlich: Die Reservierung bleibt bis zum Ende bei dir, auch wenn du keine Sitzung startest.',
    ],
    check_in_required: [
      'Ein Check-in ist erforderlich: Starte innerhalb von {grace} nach dem Beginn eine Sitzung an der Ressource. Ohne Check-in verfällt die Reservierung und der Zeitraum wird für andere freigegeben.',
    ],
    check_in_required_early: [
      'Ein Check-in ist erforderlich: Starte bis zu {early} vor dem Beginn oder innerhalb von {grace} nach dem Beginn eine Sitzung an der Ressource. Ohne Check-in verfällt die Reservierung und der Zeitraum wird für andere freigegeben.',
    ],
  },
  rejected: {
    body: ['Deine Reservierungsanfrage für <strong>{resource}</strong> ({when}) wurde abgelehnt.'],
  },
  'cancelled-by-manager': {
    body: [
      'Deine Reservierung von <strong>{resource}</strong> ({when}) wurde von einer verwaltenden Person storniert.',
    ],
  },
  'ended-early': {
    body: [
      'Eine verwaltende Person hat deine laufende Reservierung von <strong>{resource}</strong> vorzeitig beendet. Sie endet jetzt um {end}.',
    ],
  },
  removed: {
    body: [
      'Reservierungen wurden für <strong>{resource}</strong> deaktiviert, daher wurde deine Reservierung ({when}) storniert.',
    ],
    body_capacity: [
      'Für <strong>{resource}</strong> sind jetzt weniger parallele Buchungen möglich, daher passte deine Reservierung ({when}) nicht mehr und wurde storniert.',
    ],
  },
  expired: {
    body: [
      'Deine Anfrage für <strong>{resource}</strong> ({when}) wurde vor dem Beginn weder genehmigt noch abgelehnt und ist abgelaufen.',
    ],
  },
  'no-show': {
    body: [
      'Du hast dich nicht innerhalb von {grace} nach dem Beginn deiner Reservierung von <strong>{resource}</strong> ({when}) eingecheckt. Die Reservierung ist deshalb verfallen und der Zeitraum wurde für andere freigegeben.',
    ],
  },
  'still-needed': {
    subject: ['Brauchst du {resource} noch?'],
    body: [
      'Deine Reservierung von <strong>{resource}</strong> für {when} beginnt in den nächsten zwei Tagen. Bitte gib uns Bescheid, ob du sie noch brauchst. Ohne Antwort bleibt die Reservierung bestehen.',
    ],
  },
  'reminder-24h': {
    body: ['Du hast <strong>{resource}</strong> für {when} reserviert.'],
    check_in_off: [
      'Ein Check-in ist nicht erforderlich: Die Reservierung bleibt bis zum Ende bei dir, auch wenn du keine Sitzung startest.',
    ],
    check_in_required: [
      'Ein Check-in ist erforderlich: Starte innerhalb von {grace} nach dem Beginn eine Sitzung an der Ressource. Ohne Check-in verfällt die Reservierung und der Zeitraum wird für andere freigegeben.',
    ],
    check_in_required_early: [
      'Ein Check-in ist erforderlich: Starte bis zu {early} vor dem Beginn oder innerhalb von {grace} nach dem Beginn eine Sitzung an der Ressource. Ohne Check-in verfällt die Reservierung und der Zeitraum wird für andere freigegeben.',
    ],
  },
  'maintenance-affected': {
    subject: ['Wartung betrifft deine Reservierung: {resource}'],
    affected_one: [
      'Deine Reservierung ({bookings}) überschneidet sich mit diesem Zeitraum und wurde nicht automatisch storniert. Möglicherweise kannst du die Ressource nicht nutzen.',
    ],
    affected_many: [
      'Diese Reservierungen von dir überschneiden sich mit diesem Zeitraum und wurden nicht automatisch storniert: {bookings}. Möglicherweise kannst du die Ressource nicht nutzen.',
    ],
  },
  'health-unhealthy': {
    body: [
      '<strong>{resource}</strong> wurde als gestört gemeldet. Deine Reservierung ({when}) ist betroffen und kann möglicherweise nicht genutzt werden.',
    ],
  },
  'health-recovered': {
    body: ['<strong>{resource}</strong> funktioniert wieder. Deine Reservierung ({when}) kann stattfinden.'],
  },
  handover: {
    body: ['<strong>{resource}</strong> ist ab {start} reserviert. Bitte beende deine Sitzung rechtzeitig.'],
  },
  'overrun-holder': {
    body: [
      'Deine Reservierung von <strong>{resource}</strong> hat begonnen ({when}), aber die Sitzung einer anderen Person läuft noch. Die Sitzung wird nicht automatisch beendet; die Ressource sollte in Kürze frei sein.',
    ],
  },
  'overrun-user': {
    subject: ['Bitte beende die Nutzung von {resource}'],
    body: [
      '<strong>{resource}</strong> ist seit {start} reserviert (bis {end}). Bitte beende deine Sitzung jetzt; sie wird nicht automatisch beendet.',
    ],
  },
  'override-holder': {
    subject: ['{resource} wurde während deiner Reservierung gestartet'],
    body: [
      '{actor} (verwaltende Person) hat <strong>{resource}</strong> während deiner Reservierung ({when}) gestartet.',
    ],
  },
  changed: {
    body_holder: ['Du hast deine Reservierung von <strong>{resource}</strong> geändert.'],
    body_manager: ['Eine verwaltende Person hat deine Reservierung von <strong>{resource}</strong> geändert.'],
    body_approved: ['Die neue Zeit deiner Reservierung von <strong>{resource}</strong> wurde genehmigt.'],
  },
  'change-requested': {
    body: [
      '<strong>{holder}</strong> möchte die Reservierung von <strong>{resource}</strong> ändern. Bitte genehmige die Änderung oder lehne sie ab.',
    ],
  },
  'change-refused': {
    body_rejected: [
      'Die neue Zeit für deine Reservierung von <strong>{resource}</strong> ({newwhen}) wurde abgelehnt.',
    ],
    body_expired: [
      'Über die neue Zeit für deine Reservierung von <strong>{resource}</strong> ({newwhen}) wurde nicht rechtzeitig entschieden, daher ist die Anfrage abgelaufen.',
    ],
    unchanged: ['Deine Reservierung bleibt wie sie war: <strong>{when}</strong>.'],
  },
  'maintenance-change-request': {
    unchanged: ['Deine Reservierung bleibt wie sie war: <strong>{when}</strong>.'],
  },
  'cancelled-by-holder': {
    body: ['Du hast deine Reservierung von <strong>{resource}</strong> ({when}) storniert.'],
    not_you: [
      'Warst du das nicht? Dann melde dich bitte bei den Verantwortlichen deiner Werkstatt: Möglicherweise nutzt jemand dein Konto oder deine Karte.',
    ],
  },
  'ended-by-holder': {
    body: [
      'Du hast deine Reservierung von <strong>{resource}</strong> um {end} beendet. Die restliche Zeit ist wieder frei.',
    ],
  },
};
