import { describe, expect, it } from 'vitest';
import { isValidGracePeriod } from './isValidGracePeriod';

describe('isValidGracePeriod', () => {
  it('accepts whole seconds from 0 to a day', () => {
    for (const seconds of [0, 1, 60, 86_400]) expect(isValidGracePeriod(seconds)).toBe(true);
  });

  it('refuses an emptied field, fractions and values out of range', () => {
    for (const seconds of [Number.NaN, 1.5, -1, 86_401, Number.POSITIVE_INFINITY]) {
      expect(isValidGracePeriod(seconds)).toBe(false);
    }
  });
});
