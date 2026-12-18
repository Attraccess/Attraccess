import { EmailTemplateType } from '@attraccess/application-models';
import type { ShippedTranslation } from '../email-defaults';

const COPY_LINK_DE = 'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>';

export const resourceUsageNoteAddedTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED,
    locale: 'de',
    key: 'body_start',
    value: '<strong>{author}</strong> hat eine Notiz hinterlassen beim Starten von <strong>{resource}</strong>.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED,
    locale: 'de',
    key: 'body_end',
    value: '<strong>{author}</strong> hat eine Notiz hinterlassen beim Beenden von <strong>{resource}</strong>.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED,
    locale: 'de',
    key: 'button',
    value: 'Ressource ansehen',
  },
  { templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED,
    locale: 'de',
    key: 'footer',
    value: 'Sie erhalten diese E-Mail, weil Sie Einweiser, Betreuer oder Administrator dieser Ressource sind.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_NOTE_ADDED,
    locale: 'de',
    key: 'subject',
    value: 'Neue Nutzungsnotiz: {resource}',
  },
];

export const resourceSessionEndedTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.RESOURCE_SESSION_ENDED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDED,
    locale: 'de',
    key: 'body',
    value: '<strong>{actor}</strong> hat Ihre aktive Sitzung beendet auf <strong>{resource}</strong>.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDED,
    locale: 'de',
    key: 'ended_at',
    value: 'Beendet am: {time}',
  },
  { templateType: EmailTemplateType.RESOURCE_SESSION_ENDED, locale: 'de', key: 'button', value: 'Ressource ansehen' },
  { templateType: EmailTemplateType.RESOURCE_SESSION_ENDED, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDED,
    locale: 'de',
    key: 'footer',
    value:
      'Sie erhalten diese E-Mail, weil Benachrichtigungen über beendete Ressourcensitzungen in Ihren Einstellungen aktiviert sind.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDED,
    locale: 'de',
    key: 'subject',
    value: 'Sitzung auf {resource} beendet',
  },
];

export const resourceSessionEndingSoonTranslations: ShippedTranslation[] = [
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON,
    locale: 'de',
    key: 'greeting',
    value: 'Hallo {name},',
  },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON,
    locale: 'de',
    key: 'body',
    value:
      'Ihre Sitzung auf <strong>{resource}</strong> wird in etwa {minutes} Minuten automatisch beendet. Öffnen Sie die Ressource, wenn Sie sie verlängern möchten.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON,
    locale: 'de',
    key: 'ends_at',
    value: 'Automatisches Ende: {time}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON,
    locale: 'de',
    key: 'button',
    value: 'Ressource ansehen',
  },
  { templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON,
    locale: 'de',
    key: 'footer',
    value:
      'Sie erhalten diese E-Mail, weil Benachrichtigungen über das bevorstehende Ende von Ressourcensitzungen in Ihren Einstellungen aktiviert sind.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_SESSION_ENDING_SOON,
    locale: 'de',
    key: 'subject',
    value: 'Ihre Sitzung auf {resource} endet bald',
  },
];

export const maintenanceRequestCreatedTranslations: ShippedTranslation[] = [
  {
    templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED,
    locale: 'de',
    key: 'greeting',
    value: 'Hallo {name},',
  },
  {
    templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED,
    locale: 'de',
    key: 'body',
    value:
      '<strong>{reporter}</strong> hat gemeldet, dass <strong>{resource}</strong> möglicherweise gewartet werden muss.',
  },
  {
    templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED,
    locale: 'de',
    key: 'reason_label',
    value: 'Grund: {reason}',
  },
  { templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED, locale: 'de', key: 'button', value: 'Anfrage prüfen' },
  { templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED,
    locale: 'de',
    key: 'footer',
    value: 'Sie erhalten diese E-Mail, weil Sie die Wartung für diese Ressource verwalten können.',
  },
  {
    templateType: EmailTemplateType.MAINTENANCE_REQUEST_CREATED,
    locale: 'de',
    key: 'subject',
    value: 'Wartung angefordert: {resource}',
  },
];

export const resourceUsageBillingTransactionSummaryTranslations: ShippedTranslation[] = [
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'greeting',
    value: 'Hallo {name},',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'body',
    value: 'Ihre Sitzung auf <strong>{resource}</strong> ist beendet. Hier ist Ihr Beleg:',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'body_part',
    value:
      'Ein Abschnitt Ihrer Sitzung auf <strong>{resource}</strong> wurde dem Projekt <strong>{project}</strong> berechnet. Ihre Sitzung läuft weiter. Hier ist Ihr Beleg für diesen Abschnitt:',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'body_part_no_project',
    value:
      'Ein Abschnitt Ihrer Sitzung auf <strong>{resource}</strong> wurde ohne Projekt berechnet. Ihre Sitzung läuft weiter. Hier ist Ihr Beleg für diesen Abschnitt:',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'part_end_label',
    value: 'Abgerechnet bis: {time}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'start_label',
    value: 'Start: {time}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'end_label',
    value: 'Ende: {time}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'duration_label',
    value: 'Dauer: {minutes} min',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'col_item',
    value: 'Posten',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'col_qty',
    value: 'Anz.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'col_unit',
    value: 'Einheit',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'col_total',
    value: 'Gesamt',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'total_credits',
    value: 'Gesamtkosten',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'new_balance',
    value: 'Neues Guthaben',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'subject',
    value: 'Ihr Nutzungsbeleg für {resource}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'billing_factor_applied',
    value: 'Angewendeter Abrechnungsfaktor: {factor}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'item_session_duration',
    value: 'Sitzungszeit',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'item_operating_duration',
    value: 'Zugeordnete Betriebszeit',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'item_fixed_fee',
    value: 'Feste Sitzungsgebühr',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'item_billing_factor',
    value: 'Anpassung durch Abrechnungsfaktor',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'meter_unavailable',
    value: 'Endwert nicht verfügbar; keine Zählergebühr enthalten.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'duration_measured',
    value: 'Gemessen: {seconds} s',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'duration_billed',
    value: 'Abgerechnet: {minutes} min',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'duration_rate',
    value: '{credits} Credits/min',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'col_rate',
    value: 'Preis',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'quantity_unavailable',
    value: 'Nicht verfügbar',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'shared_marker',
    value: 'Geteilt',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'share_of_meter',
    value: '{share} — Ihr Anteil an {total}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'share_of_time',
    value: '{share} s — Ihr Anteil an {total} s',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'segment_meter',
    value:
      '{start} – {end}: Personen: {people}, gesamt {total} ({totalCredits} Credits), Ihr Anteil {share} ({shareCredits} Credits)',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'segment_time',
    value:
      '{start} – {end}: Personen: {people}, gesamt {total} s ({totalCredits} Credits), Ihr Anteil {share} s ({shareCredits} Credits)',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'meter_share_pending',
    value: 'Ausstehend: Ihr Anteil wird separat abgerechnet, sobald der Zähler wieder gelesen werden kann.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_USAGE_BILLING_TRANSACTION_SUMMARY,
    locale: 'de',
    key: 'quantity_pending',
    value: 'Ausstehend',
  },
];

export const userRetrainingRequiredTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.USER_RETRAINING_REQUIRED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'body',
    value: 'Ihre Einweisung für <strong>{resource}</strong> muss erneuert werden.',
  },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'reason_age',
    value: 'Ihre Einweisung hat ihr maximales Alter erreicht und muss erneuert werden.',
  },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'reason_inactivity',
    value: 'Sie haben diese Ressource längere Zeit nicht genutzt und müssen neu eingewiesen werden.',
  },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'reason_default',
    value: 'Ihre Einweisung muss erneuert werden.',
  },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'blocks_access',
    value: 'Der Zugang zu dieser Ressource ist gesperrt, bis Sie von einem Einweiser neu eingewiesen wurden.',
  },
  { templateType: EmailTemplateType.USER_RETRAINING_REQUIRED, locale: 'de', key: 'button', value: 'Ressource öffnen' },
  { templateType: EmailTemplateType.USER_RETRAINING_REQUIRED, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'footer',
    value: 'Sie erhalten diese E-Mail, weil Ihre Einweisung für diese Ressource erneuert werden muss.',
  },
  {
    templateType: EmailTemplateType.USER_RETRAINING_REQUIRED,
    locale: 'de',
    key: 'subject',
    value: 'Einweisung erforderlich: {resource}',
  },
];

export const resourceTakeoverTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.RESOURCE_TAKEOVER, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.RESOURCE_TAKEOVER,
    locale: 'de',
    key: 'body',
    value: '<strong>{actor}</strong> hat Ihre aktive Sitzung übernommen auf <strong>{resource}</strong>.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_TAKEOVER,
    locale: 'de',
    key: 'unexpected_note',
    value:
      'Wenn dies unerwartet war, prüfen Sie bitte die Ressourcennutzungsseite oder kontaktieren Sie einen Betreuer.',
  },
  { templateType: EmailTemplateType.RESOURCE_TAKEOVER, locale: 'de', key: 'button', value: 'Ressource ansehen' },
  { templateType: EmailTemplateType.RESOURCE_TAKEOVER, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.RESOURCE_TAKEOVER,
    locale: 'de',
    key: 'subject',
    value: '{resource} wurde übernommen',
  },
];

export const resourceHealthChangedTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'body_degraded',
    value: 'Ressource <strong>{resource}</strong> ist ausgefallen.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'body_recovered',
    value: 'Ressource <strong>{resource}</strong> ist wieder gesund.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'subsystem_label',
    value: 'Subsystem: <strong>{subsystem}</strong>',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'previous_status',
    value: 'Vorheriger Status: <strong>{status}</strong>',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'new_status',
    value: 'Neuer Status: <strong>{status}</strong>',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'reason_label',
    value: 'Grund: {reason}',
  },
  { templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED, locale: 'de', key: 'button', value: 'Ressource öffnen' },
  { templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'footer',
    value: 'Sie erhalten diese E-Mail, weil Sie diese Ressource verwalten können.',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'subject_degraded',
    value: 'Ressource ausgefallen: {resource}',
  },
  {
    templateType: EmailTemplateType.RESOURCE_HEALTH_CHANGED,
    locale: 'de',
    key: 'subject_recovered',
    value: 'Ressource wiederhergestellt: {resource}',
  },
];

export const messageReceivedTranslations: ShippedTranslation[] = [
  { templateType: EmailTemplateType.MESSAGE_RECEIVED, locale: 'de', key: 'greeting', value: 'Hallo {name},' },
  {
    templateType: EmailTemplateType.MESSAGE_RECEIVED,
    locale: 'de',
    key: 'body',
    value: '<strong>{sender}</strong> hat Ihnen eine Nachricht geschickt, während Sie offline waren:',
  },
  { templateType: EmailTemplateType.MESSAGE_RECEIVED, locale: 'de', key: 'button', value: 'Gespräch öffnen' },
  { templateType: EmailTemplateType.MESSAGE_RECEIVED, locale: 'de', key: 'copy_link', value: COPY_LINK_DE },
  {
    templateType: EmailTemplateType.MESSAGE_RECEIVED,
    locale: 'de',
    key: 'footer',
    value: 'Sie erhalten diese E-Mail, weil Sie offline waren, als diese Nachricht ankam.',
  },
  {
    templateType: EmailTemplateType.MESSAGE_RECEIVED,
    locale: 'de',
    key: 'subject',
    value: 'Neue Nachricht von {sender}',
  },
];
