import { serverTimeZone } from '../../common/server-time-zone';

/**
 * Reader clock zone maths. The only place in the reader code that works out a zone offset: every reader payload
 * that carries a local time offset goes through `processOffsetMinutes`.
 */

/** Readers accept offsets in [-840, 840] minutes east of UTC. */
const MAX_OFFSET_MINUTES = 840;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(zone, formatter);
  }
  return formatter;
}

/** Minutes east of UTC that `zone` observes at `at`. DST-correct, because it is computed per instant. */
export function zoneOffsetMinutes(zone: string, at: Date): number {
  const parts: Record<string, number> = {};
  for (const part of formatterFor(zone).formatToParts(at)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const localAsUtc = Date.UTC(
    parts['year'],
    parts['month'] - 1,
    parts['day'],
    parts['hour'],
    parts['minute'],
    parts['second'],
  );
  const wholeSecond = Math.floor(at.getTime() / 1000) * 1000;
  const offset = Math.round((localAsUtc - wholeSecond) / 60000);
  return Math.max(-MAX_OFFSET_MINUTES, Math.min(MAX_OFFSET_MINUTES, offset)) || 0;
}

/**
 * Offset (minutes east of UTC) of the instance's time zone (`serverTimeZone()`) at `at`, the same zone e-mails,
 * reservations and the plugin update window use. DST-correct per instant.
 */
export function processOffsetMinutes(at: Date): number {
  return zoneOffsetMinutes(serverTimeZone(), at);
}
