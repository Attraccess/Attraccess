import { Injectable } from '@nestjs/common';
import { processOffsetMinutes } from './reader-time-zone';
import { readerServerTime, type ReaderServerTimePayload } from './websocket-reader-payloads';

/**
 * The time every reader shows: the one time zone of the instance, the API process zone (`TZ`, UTC when unset). The
 * one place readers get their clock offset from, so a reader never differs from the server.
 */
@Injectable()
export class ReaderTimeZoneService {
  /** Offset (minutes east of UTC) a reader shows `at`; the single source for reader payload offsets. */
  readerUtcOffsetMinutes(_readerId: number | undefined, at: Date = new Date()): number {
    return processOffsetMinutes(at);
  }

  /** `serverTime` for a reader. */
  serverTimeFor(_readerId: number | undefined, now: Date = new Date()): ReaderServerTimePayload {
    return readerServerTime(now);
  }
}
