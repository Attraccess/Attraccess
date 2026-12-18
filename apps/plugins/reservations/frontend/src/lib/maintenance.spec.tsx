import { describe, expect, it } from 'vitest';
import { maintenanceDuring } from './maintenance';

const at = (hour: number) => new Date(Date.UTC(2030, 0, 15, hour)).toISOString();
const span = (from: number, to: number) => ({ startTime: at(from), endTime: at(to) });

describe('maintenanceDuring', () => {
  const windows = [
    { startTime: at(12), endTime: at(14) },
    { startTime: at(18), endTime: null },
  ];

  it('finds the windows a time overlaps and none for a time next to them', () => {
    expect(maintenanceDuring(windows, span(13, 15))).toEqual([windows[0]]);
    expect(maintenanceDuring(windows, span(14, 18))).toEqual([]);
    expect(maintenanceDuring(windows, span(10, 12))).toEqual([]);
  });

  it('never ends a window without an end', () => {
    expect(maintenanceDuring(windows, span(20, 21))).toEqual([windows[1]]);
    expect(maintenanceDuring(windows, span(11, 21))).toEqual(windows);
  });

  it('finds nothing without a time', () => {
    expect(maintenanceDuring(windows, null)).toEqual([]);
  });
});
