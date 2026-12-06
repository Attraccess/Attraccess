import { describe, expect, it } from 'vitest';
import { isKonamiCode, konamiCode, pushKonamiKey, touchToKonamiKey } from './konamiCode';

describe('Konami code', () => {
  it('keeps only the last keys, lower-cased, and recognises the full code', () => {
    let recent: string[] = [];
    for (const key of ['X', 'ArrowUp', ...konamiCode.slice(0, -2), 'B', 'A']) recent = pushKonamiKey(recent, key);
    expect(recent).toHaveLength(konamiCode.length);
    expect(isKonamiCode(recent)).toBe(true);
    expect(isKonamiCode(recent.slice(1))).toBe(false);
  });

  it.each([
    [0, -80, 'arrowup'],
    [0, 80, 'arrowdown'],
    [-80, 0, 'arrowleft'],
    [80, 0, 'arrowright'],
  ])('turns a swipe of (%i, %i) into %s', (dx, dy, key) => {
    expect(touchToKonamiKey(dx, dy, 200, [])).toBe(key);
  });

  it('turns two taps into B and then A', () => {
    expect(touchToKonamiKey(0, 0, 100, ['arrowright'])).toBe('b');
    expect(touchToKonamiKey(3, 2, 100, ['arrowright', 'b'])).toBe('a');
  });

  it('ignores slow touches, short drags and diagonal swipes', () => {
    expect(touchToKonamiKey(0, -80, 900, [])).toBeNull();
    expect(touchToKonamiKey(0, -25, 200, [])).toBeNull();
    expect(touchToKonamiKey(80, 70, 200, [])).toBeNull();
  });
});
