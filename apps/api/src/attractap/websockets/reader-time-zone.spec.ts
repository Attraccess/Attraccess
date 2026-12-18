import { ReaderTimeZoneService } from './reader-time-zone.service';

describe('reader time zone', () => {
  const zones = new ReaderTimeZoneService();
  const winter = new Date('2026-01-15T12:00:00Z');
  const summer = new Date('2026-07-15T12:00:00Z');

  // The zone is the one of the API process (`TZ`); the offsets are what that zone observes at each instant.
  it('gives every reader the offset of the server zone, with daylight saving', () => {
    expect(zones.readerUtcOffsetMinutes(1, winter)).toBe(-winter.getTimezoneOffset() || 0);
    expect(zones.readerUtcOffsetMinutes(2, summer)).toBe(-summer.getTimezoneOffset() || 0);
    expect(zones.readerUtcOffsetMinutes(undefined, summer)).toBe(-summer.getTimezoneOffset() || 0);
  });

  it('sends the same offset with the clock sample', () => {
    expect(zones.serverTimeFor(1, summer)).toEqual({
      epochMs: summer.getTime(),
      utcOffsetMinutes: -summer.getTimezoneOffset() || 0,
    });
  });
});
