import { Injectable } from '@nestjs/common';
import { processOffsetMinutes } from './reader-time-zone';
import { readerServerTime, type ReaderServerTimePayload } from './websocket-reader-payloads';

/**
 * The time every reader shows: the one time zone of the instance (`serverTimeZone()`, from `TZ`). Every reader
 * gets the same offset; the service is the seam reader payloads take it from, so tests can pin it.
 */
@Injectable()
export class ReaderTimeZoneService {
  /** Offset (minutes east of UTC) readers show `at`; the single source for reader payload offsets. */
  readerUtcOffsetMinutes(at: Date = new Date()): number {
    return processOffsetMinutes(at);
  }

  /** `serverTime` for a reader. */
  serverTimeFor(now: Date = new Date()): ReaderServerTimePayload {
    return readerServerTime(now);
  }
}
