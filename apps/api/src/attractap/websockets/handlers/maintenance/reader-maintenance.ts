import type { ResourceHealthRecord, ResourceMaintenanceRecord } from '@attraccess/application-models';
import { healthEntryPlugin } from '@attraccess/shared';
import { readableMaintenanceReason } from '../../../../resources/maintenances/maintenance-reason-text';
import type { OpenMaintenanceRequests } from '../../../../resources/maintenances/maintenance-request-store.port';

/** Three lines of the card on the details screen hold about 130 characters; the full text is loaded on demand. */
export const MAX_LISTED_REASON_CHARS = 160;

/** Reasons can be of any length on the web. The reader scrolls up to this much. */
export const MAX_READER_TEXT_CHARS = 2000;

/** The ids are 32 bit integers in the database, which refuses a larger one with an error. */
export const MAX_DATABASE_ID = 2 ** 31 - 1;

/** `text` with at most `max` characters, never cutting a surrogate pair. Three dots: the reader fonts lack "\u2026". */
export function shorten(text: string, max: number): string {
  const characters = Array.from(text);
  return characters.length <= max
    ? text
    : `${characters
        .slice(0, max - 3)
        .join('')
        .trimEnd()}...`;
}

/** An instant as the reader needs it: without a tz database it renders local time from the offset of that instant. */
export interface ReaderClock {
  now: Date;
  offsetMinutes: (at: Date) => number;
  language: 'en' | 'de';
}

const reasonText = (maintenance: ResourceMaintenanceRecord, clock: ReaderClock): string =>
  readableMaintenanceReason(maintenance.reason ?? '', clock.language).trim();

const isOverdue = (end: Date | null, now: Date): boolean => end !== null && end <= now;

/**
 * The active maintenances of a resource as the one card the reader shows: the earliest start, the latest expected
 * end (none when one of them has none) and every reason on its own line. `active` is ordered by start.
 */
export function listedMaintenance(active: ResourceMaintenanceRecord[], clock: ReaderClock) {
  if (active.length === 0) return undefined;
  const start = active[0].startTime;
  const ends = active.map((maintenance) => maintenance.endTime ?? null);
  const end = ends.includes(null) ? null : new Date(Math.max(...ends.map((at) => at.getTime())));
  const reason = active
    .map((maintenance) => reasonText(maintenance, clock))
    .filter(Boolean)
    .join('\n');
  const listed = shorten(reason, MAX_LISTED_REASON_CHARS);
  return {
    count: active.length,
    reason: listed,
    reasonShortened: listed !== reason,
    startTime: start.toISOString(),
    startTimeUtcOffsetMinutes: clock.offsetMinutes(start),
    endTime: end?.toISOString() ?? null,
    endTimeUtcOffsetMinutes: end ? clock.offsetMinutes(end) : null,
    overdue: isOverdue(end, clock.now),
  };
}

/**
 * Only for people who may manage the maintenance of the resource; its presence tells the reader that this server
 * takes the maintenance events. Report data needs the license. The age is relative, for readers without a clock.
 */
export function listedManagement(licensed: boolean, open: OpenMaintenanceRequests | undefined, now: Date) {
  return {
    licensed,
    openReports: licensed ? (open?.count ?? 0) : 0,
    newestReportAgeSeconds:
      licensed && open ? Math.max(0, Math.floor((now.getTime() - open.newestAt.getTime()) / 1000)) : null,
  };
}

/** One active maintenance with its full reason, for the reason screen and the choice of which one to finish. */
export function detailedMaintenance(maintenance: ResourceMaintenanceRecord, clock: ReaderClock) {
  const end = maintenance.endTime ?? null;
  return {
    id: maintenance.id,
    reason: shorten(reasonText(maintenance, clock), MAX_READER_TEXT_CHARS),
    startTime: maintenance.startTime.toISOString(),
    startTimeUtcOffsetMinutes: clock.offsetMinutes(maintenance.startTime),
    endTime: end?.toISOString() ?? null,
    endTimeUtcOffsetMinutes: end ? clock.offsetMinutes(end) : null,
    overdue: isOverdue(end, clock.now),
  };
}

/** The "name: reason" text of a fault. Readers without capabilities.maintenance get the English fallback. */
export function faultText(
  fault: Pick<ResourceHealthRecord, 'identifier' | 'reason'>,
  language: ReaderClock['language'] = 'en',
): string {
  const reason = (fault.reason ?? '').trim() || (language === 'de' ? 'Störung' : 'Unhealthy');
  // A plugin's stored identifier means nothing to a person; its reason names what is wrong.
  const identifier = healthEntryPlugin(fault.identifier) ? '' : (fault.identifier ?? '').trim();
  return identifier ? `${identifier}: ${reason}` : reason;
}

/** One fault with the id that clears it. */
export function detailedFault(fault: ResourceHealthRecord, clock: ReaderClock) {
  const reportedAt = new Date(fault.lastReportedAt);
  return {
    id: fault.id,
    text: shorten(faultText(fault, clock.language), 300),
    name: shorten(healthEntryPlugin(fault.identifier) ?? (fault.identifier ?? '').trim(), 80),
    reportedAt: reportedAt.toISOString(),
    reportedAtUtcOffsetMinutes: clock.offsetMinutes(reportedAt),
  };
}
