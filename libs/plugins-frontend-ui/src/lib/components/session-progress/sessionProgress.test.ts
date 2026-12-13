import { describe, expect, it } from 'vitest';
import { sessionProgress } from './sessionProgress';

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

describe('sessionProgress', () => {
  it('is the share of the session that has passed', () => {
    expect(sessionProgress(at(0), at(120), at(30))).toBe(25);
  });
  it('clamps before the start and after the end', () => {
    expect(sessionProgress(at(10), at(20), at(0))).toBe(0);
    expect(sessionProgress(at(10), at(20), at(30))).toBe(100);
  });
  it('recomputes when the end is extended', () => {
    expect(sessionProgress(at(0), at(60), at(30))).toBe(50);
    expect(sessionProgress(at(0), at(120), at(30))).toBe(25);
  });
  it('is full for an empty or inverted range', () => {
    expect(sessionProgress(at(10), at(10), at(10))).toBe(100);
  });
});
