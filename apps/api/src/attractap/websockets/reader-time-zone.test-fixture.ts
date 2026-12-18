import { readerServerTime } from './websocket-reader-payloads';
import { processOffsetMinutes } from './reader-time-zone';

/** A ReaderTimeZoneService: every reader follows the server zone, or `offsetMinutes`. */
export function readerTimeZoneStub(offsetMinutes: (at: Date) => number = processOffsetMinutes) {
  return {
    readerUtcOffsetMinutes: (at: Date = new Date()) => offsetMinutes(at),
    serverTimeFor: (now: Date = new Date()) => readerServerTime(now),
  };
}
