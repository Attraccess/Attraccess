import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from './relativeTime';

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-19T12:00:00.000Z');
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);

  it('names the largest unit that fits', () => {
    expect(formatRelativeTime(ago(5 * 60), 'en', now)).toBe('5 minutes ago');
    expect(formatRelativeTime(ago(3 * 3600), 'en', now)).toBe('3 hours ago');
    expect(formatRelativeTime(ago(24 * 3600), 'en', now)).toBe('yesterday');
    expect(formatRelativeTime(ago(14 * 24 * 3600), 'en', now)).toBe('2 weeks ago');
    expect(formatRelativeTime(ago(400 * 24 * 3600), 'en', now)).toBe('last year');
  });

  it('reads a time ahead of the clock as now', () => {
    expect(formatRelativeTime(ago(-10 * 60), 'en', now)).toBe('now');
    expect(formatRelativeTime(ago(-3 * 24 * 3600), 'de', now)).toBe('jetzt');
  });

  it('reads a moment ago as now, in the language given', () => {
    expect(formatRelativeTime(ago(10), 'en', now)).toBe('now');
    expect(formatRelativeTime(ago(2 * 24 * 3600), 'de', now)).toBe('vorgestern');
  });
});
