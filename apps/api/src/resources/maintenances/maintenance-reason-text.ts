type ReasonLanguage = 'en' | 'de';

/** The texts of the reasons a maintenance schedule writes, as the web app's MaintenanceReasonDisplay has them. */
const SCHEDULE_REASONS: Record<ReasonLanguage, Record<string, string>> = {
  en: {
    'reason.auto.usageHoursMinutes': '{{scheduleName}} ({{duration}} minutes usage reached)',
    'reason.auto.usageHoursHours': '{{scheduleName}} ({{duration}} hours usage reached)',
    'reason.auto.usageHoursDays': '{{scheduleName}} ({{duration}} days usage reached)',
    'reason.auto.usageCount': '{{scheduleName}} ({{count}} usage sessions reached)',
    'reason.auto.timeIntervalMinutes': '{{scheduleName}} ({{duration}} minutes since last maintenance)',
    'reason.auto.timeIntervalHours': '{{scheduleName}} ({{duration}} hours since last maintenance)',
    'reason.auto.timeIntervalDays': '{{scheduleName}} ({{duration}} days since last maintenance)',
    'reason.auto.fallback': '{{scheduleName}} (schedule {{scheduleId}})',
  },
  de: {
    'reason.auto.usageHoursMinutes': '{{scheduleName}} ({{duration}} Minuten Nutzung erreicht)',
    'reason.auto.usageHoursHours': '{{scheduleName}} ({{duration}} Stunden Nutzung erreicht)',
    'reason.auto.usageHoursDays': '{{scheduleName}} ({{duration}} Tage Nutzung erreicht)',
    'reason.auto.usageCount': '{{scheduleName}} ({{count}} Nutzungssitzungen erreicht)',
    'reason.auto.timeIntervalMinutes': '{{scheduleName}} ({{duration}} Minuten seit letzter Wartung)',
    'reason.auto.timeIntervalHours': '{{scheduleName}} ({{duration}} Stunden seit letzter Wartung)',
    'reason.auto.timeIntervalDays': '{{scheduleName}} ({{duration}} Tage seit letzter Wartung)',
    'reason.auto.fallback': '{{scheduleName}} (Zeitplan {{scheduleId}})',
  },
};

/**
 * A maintenance reason as text, for a SCADA feed or a reader. A schedule stores a translation key with its values;
 * neither has anything to translate it with. Everything else was typed by someone and stays as it is.
 */
export function readableMaintenanceReason(reason: string, language: ReasonLanguage = 'en'): string {
  let parsed: { i18nKey?: unknown; details?: unknown } | null;
  try {
    parsed = JSON.parse(reason);
  } catch {
    return reason;
  }
  const texts = SCHEDULE_REASONS[language];
  const key = parsed?.i18nKey;
  if (typeof key !== 'string' || !Object.hasOwn(texts, key)) return reason;
  const details = (parsed?.details ?? {}) as Record<string, unknown>;
  // Anybody can type such a text, and turning an object into text may throw.
  const valueOf = (name: string) =>
    typeof details[name] === 'string' || typeof details[name] === 'number' ? String(details[name]) : '';
  return texts[key].replace(/\{\{(\w+)\}\}/g, (_match, name: string) => valueOf(name)).trim();
}
