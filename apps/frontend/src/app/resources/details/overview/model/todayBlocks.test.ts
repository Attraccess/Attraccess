import { describe, expect, it } from 'vitest';
import { buildTodayBlocks, dayBounds } from './todayBlocks';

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

  it('measures the day in local time across DST', () => {
    const { start, end } = dayBounds(new Date(2026, 2, 29, 12));
    expect(end.getTime() - start.getTime()).toBeLessThanOrEqual(25 * 3600_000);
  });
});
