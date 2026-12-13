import { defaultDuration, durationBounds, durationPresets, nextDuration } from './durations';

const rules = (timeStepMinutes: number, minDurationMinutes: number, maxDurationMinutes: number) => ({
  timeStepMinutes,
  minDurationMinutes,
  maxDurationMinutes,
});
const always = () => true;

describe('durations', () => {
  it('offers 30 min, 1 h, 2 h and 4 h where the rules allow them, with 1 h chosen first', () => {
    expect(durationPresets(rules(15, 15, 240))).toEqual([30, 60, 120, 240]);
    expect(defaultDuration(rules(15, 15, 240))).toBe(60);
  });

  it.each([
    ['only one length', rules(60, 60, 60), [60], 60],
    ['a short maximum', rules(15, 15, 90), [30, 60, 90], 60],
    ['a long minimum', rules(60, 480, 10080), [480, 960, 1920, 3840], 480],
    ['a whole-day step', rules(1440, 1440, 4320), [1440, 2880, 4320], 1440],
    ['an odd step', rules(45, 45, 180), [45, 135, 180], 45],
    ['a minimum off the step', rules(30, 45, 240), [60, 120, 240], 60],
  ])('%s: valid, different durations only', (_name, settings, presets, first) => {
    expect(durationPresets(settings)).toEqual(presets);
    expect(defaultDuration(settings)).toBe(first);
    const { min, max } = durationBounds(settings);
    for (const preset of presets) {
      expect(preset % settings.timeStepMinutes).toBe(0);
      expect(preset).toBeGreaterThanOrEqual(min);
      expect(preset).toBeLessThanOrEqual(max);
    }
  });

  it('moves in bigger steps the longer the booking is, and back over the same values', () => {
    const week = rules(15, 15, 10080);
    const up = (from: number) => nextDuration(week, from, 1, always);
    const down = (from: number) => nextDuration(week, from, -1, always);
    expect([up(60), up(225), up(240), up(1380), up(1440), up(8640)]).toEqual([75, 240, 300, 1440, 2880, 10080]);
    expect([down(75), down(240), down(300), down(1440), down(2880)]).toEqual([60, 225, 240, 1380, 1440]);
    expect(up(10080)).toBeNull();
    expect(down(15)).toBeNull();
  });

  it('falls back to the smallest step when the big one does not fit', () => {
    expect(nextDuration(rules(15, 15, 480), 240, 1, (minutes) => minutes <= 255)).toBe(255);
    expect(nextDuration(rules(15, 15, 480), 240, 1, (minutes) => minutes <= 240)).toBeNull();
    expect(nextDuration(rules(15, 15, 250), 240, 1, always)).toBeNull();
  });

  it('goes down in one step to the longest duration that fits', () => {
    const upTo = (longest: number) => (minutes: number) => minutes <= longest;
    expect(nextDuration(rules(15, 15, 480), 60, -1, upTo(30))).toBe(30);
    expect(nextDuration(rules(15, 15, 10080), 10080, -1, upTo(105))).toBe(105);
    expect(nextDuration(rules(15, 15, 480), 60, -1, upTo(15))).toBe(15);
    expect(nextDuration(rules(15, 30, 480), 60, -1, upTo(15))).toBeNull();
    expect(nextDuration(rules(60, 60, 60), 60, -1, always)).toBeNull();
  });
});
