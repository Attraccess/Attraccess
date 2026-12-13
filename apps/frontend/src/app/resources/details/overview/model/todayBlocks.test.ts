import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTodayBlocks, dayBounds, hourMarks } from './todayBlocks';

const at = (hour: number, minute = 0) => new Date(2026, 5, 10, hour, minute);
const now = at(14, 0);

describe('buildTodayBlocks', () => {
  it('places a finished session on the 0 to 100 track', () => {
    const [block] = buildTodayBlocks([{ startTime: at(6), endTime: at(12) }], [], now);
    expect(block.startPct).toBeCloseTo(25);
    expect(block.endPct).toBeCloseTo(50);
    expect(block.running).toBe(false);
  });

  it('clips a session that began yesterday to midnight', () => {
    const [block] = buildTodayBlocks([{ startTime: new Date(2026, 5, 9, 23, 0), endTime: at(1) }], [], now);
    expect(block.startPct).toBe(0);
    expect(block.endPct).toBeCloseTo((1 / 24) * 100);
  });

  it('drops sessions that ended before midnight and ones still without an end', () => {
    const blocks = buildTodayBlocks(
      [
        { startTime: new Date(2026, 5, 9, 20), endTime: new Date(2026, 5, 9, 22) },
        { startTime: at(9), endTime: null },
      ],
      [],
      now,
    );
    expect(blocks).toEqual([]);
  });

  it("grows the running session to now and marks the viewer's own", () => {
    const [own, other] = buildTodayBlocks(
      [],
      [
        { startTime: at(13), userId: 7 },
        { startTime: at(12), userId: 8 },
      ],
      now,
      7,
    );
    expect(own.running && own.mine).toBe(true);
    expect(own.endPct).toBeCloseTo((14 / 24) * 100);
    expect(other.mine).toBe(false);
  });

  it('keeps a running session that started yesterday, clipped to midnight', () => {
    const [block] = buildTodayBlocks([], [{ startTime: new Date(2026, 5, 9, 22) }], now);
    expect(block.startPct).toBe(0);
  });

  it('shows nothing for no sessions', () => {
    expect(buildTodayBlocks([], [], now)).toEqual([]);
  });

  it('drops a session that ended exactly at midnight', () => {
    expect(buildTodayBlocks([{ startTime: new Date(2026, 5, 9, 22), endTime: at(0) }], [], now)).toEqual([]);
  });

  it('marks no running session as mine without a viewer', () => {
    const [block] = buildTodayBlocks([], [{ startTime: at(13), userId: 7 }], now, undefined);
    expect(block.running).toBe(true);
    expect(block.mine).toBe(false);
  });

  it('grows a running session that started yesterday from midnight to now', () => {
    const [block] = buildTodayBlocks([], [{ startTime: new Date(2026, 5, 9, 22), userId: 7 }], now, 7);
    expect(block.startPct).toBe(0);
    expect(block.endPct).toBeCloseTo((14 / 24) * 100);
    expect(block.from).toEqual(at(0));
    expect(block.mine).toBe(true);
  });

  it('counts a session once when the active list still shows one the history has as finished', () => {
    const blocks = buildTodayBlocks(
      [
        { id: 4, startTime: at(9), endTime: at(13, 30) },
        { id: 5, startTime: at(13), endTime: null },
      ],
      [
        { id: 4, startTime: at(9), userId: 7 },
        { id: 5, startTime: at(13), userId: 8 },
      ],
      now,
      7,
    );
    expect(blocks.map((block) => [block.key, block.running])).toEqual([
      ['h4', false],
      ['a5', true],
    ]);
  });
});

describe('a DST day (Europe/Berlin)', () => {
  // Node reads TZ again when it changes, so the dates below are Berlin local times in every CI time zone.
  afterEach(() => vi.unstubAllEnvs());

  it('is 23 hours long on 2026-03-29 and places sessions and hour labels by real time', () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    const noon = new Date(2026, 2, 29, 12);
    const { start, end } = dayBounds(noon);
    expect(end.getTime() - start.getTime()).toBe(23 * 3600_000);

    // 06:00 local is 5 real hours after midnight: 5 of 23.
    const six = hourMarks({ start, end }).find((mark) => mark.hour === 6);
    expect(six?.pct).toBeCloseTo((5 / 23) * 100);
    const [block] = buildTodayBlocks([{ startTime: new Date(2026, 2, 29, 6), endTime: noon }], [], noon);
    expect(block.startPct).toBeCloseTo(six?.pct ?? -1);
    expect(hourMarks({ start, end }).at(-1)?.pct).toBeCloseTo(100);
  });

  it('is 25 hours long on 2026-10-25', () => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    const { start, end } = dayBounds(new Date(2026, 9, 25, 12));
    expect(end.getTime() - start.getTime()).toBe(25 * 3600_000);
  });
});
