import { readerServerTime } from './websocket-reader-payloads';
import { processOffsetMinutes } from './reader-time-zone';

/** A ReaderTimeZoneService without plugin zones: every reader follows the API process zone, or `offsetMinutes`. */
export function readerTimeZoneStub(offsetMinutes: (at: Date) => number = processOffsetMinutes) {
  return {
    cachedZone: () => null,
    readerUtcOffsetMinutes: (_readerId: number | undefined, at: Date = new Date()) => offsetMinutes(at),
    serverTimeFor: (_readerId: number | undefined, now: Date = new Date()) => readerServerTime(now),
    forget: () => undefined,
    forgetUnlessInUse: () => undefined,
    onHeartbeat: () => undefined,
    resourceGeneration: () => 0,
    resolve: async () => null,
  };
}
