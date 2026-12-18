import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ReaderTimeZoneService } from './reader-time-zone.service';

let mockZone = 'Europe/Berlin';
jest.mock('../../common/server-time-zone', () => ({ serverTimeZone: () => mockZone }));

describe('reader time zone', () => {
  const zones = new ReaderTimeZoneService();
  const winter = new Date('2026-01-15T12:00:00Z');
  const summer = new Date('2026-07-15T12:00:00Z');

  afterEach(() => {
    mockZone = 'Europe/Berlin';
  });

  it('gives every reader the offset of the server zone, with daylight saving', () => {
    expect(zones.readerUtcOffsetMinutes(winter)).toBe(60);
    expect(zones.readerUtcOffsetMinutes(summer)).toBe(120);
  });

  it('follows the server zone, not the zone of the test host', () => {
    mockZone = 'America/New_York';
    expect(zones.readerUtcOffsetMinutes(winter)).toBe(-300);
    mockZone = 'Asia/Kolkata';
    expect(zones.readerUtcOffsetMinutes(summer)).toBe(330);
    mockZone = 'UTC';
    expect(Object.is(zones.readerUtcOffsetMinutes(summer), 0)).toBe(true);
  });

  it('sends the same offset with the clock sample', () => {
    expect(zones.serverTimeFor(summer)).toEqual({ epochMs: summer.getTime(), utcOffsetMinutes: 120 });
  });
});

describe('reader payloads', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });

  // An offset read from the process (`getTimezoneOffset`) can differ from the server zone, for example for
  // `TZ=GMT+5`; reader offsets go through the reader zone helper.
  it('read no zone offset except through the reader zone helper', () => {
    const root = join(__dirname, '..');
    const offenders = walk(root).filter(
      (file) =>
        file.endsWith('.ts') && !file.endsWith('.spec.ts') && readFileSync(file, 'utf8').includes('getTimezoneOffset'),
    );
    expect(offenders).toEqual([]);
  });
});
