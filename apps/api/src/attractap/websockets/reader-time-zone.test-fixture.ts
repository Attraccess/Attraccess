import { readerServerTime } from './websocket-reader-payloads';
import { processOffsetMinutes } from './reader-time-zone';

/** A ReaderTimeZoneService: every reader follows the API process zone, or `offsetMinutes`. */
export function readerTimeZoneStub(offsetMinutes: (at: Date) => number = processOffsetMinutes) {
  return {
    readerUtcOffsetMinutes: (_readerId: number | undefined, at: Date = new Date()) => offsetMinutes(at),
    serverTimeFor: (_readerId: number | undefined, now: Date = new Date()) => readerServerTime(now),
  };
}
