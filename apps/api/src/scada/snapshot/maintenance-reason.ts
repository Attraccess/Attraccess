/** The English texts of the reasons a maintenance schedule writes, as the web app's MaintenanceReasonDisplay has them. */
const SCHEDULE_REASONS: Record<string, string> = {
  'reason.auto.usageHoursMinutes': '{{scheduleName}} ({{duration}} minutes usage reached)',
  'reason.auto.usageHoursHours': '{{scheduleName}} ({{duration}} hours usage reached)',
  'reason.auto.usageHoursDays': '{{scheduleName}} ({{duration}} days usage reached)',
  'reason.auto.usageCount': '{{scheduleName}} ({{count}} usage sessions reached)',
  'reason.auto.timeIntervalMinutes': '{{scheduleName}} ({{duration}} minutes since last maintenance)',
  'reason.auto.timeIntervalHours': '{{scheduleName}} ({{duration}} hours since last maintenance)',
  'reason.auto.timeIntervalDays': '{{scheduleName}} ({{duration}} days since last maintenance)',
  'reason.auto.fallback': '{{scheduleName}} (schedule {{scheduleId}})',
};

/**
 * A maintenance reason as text. A schedule stores a translation key with its values; a SCADA has nothing to
 * translate it with. Everything else was typed by someone and stays as it is.
 */
export function readableMaintenanceReason(reason: string): string {
  let parsed: { i18nKey?: unknown; details?: unknown } | null;
  try {
    parsed = JSON.parse(reason);
  } catch {
    return reason;
  }
  const key = parsed?.i18nKey;
  if (typeof key !== 'string' || !Object.hasOwn(SCHEDULE_REASONS, key)) return reason;
  const details = (parsed?.details ?? {}) as Record<string, unknown>;
  return SCHEDULE_REASONS[key].replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(details[name] ?? '')).trim();
}
