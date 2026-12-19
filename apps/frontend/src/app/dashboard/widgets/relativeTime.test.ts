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

  it('counts whole units, so a unit is not reached before its time', () => {
    expect(formatRelativeTime(ago(23 * 3600 + 40 * 60), 'en', now)).toBe('23 hours ago');
    expect(formatRelativeTime(ago(59 * 60 + 40), 'en', now)).toBe('59 minutes ago');
    expect(formatRelativeTime(ago(6.6 * 24 * 3600), 'en', now)).toBe('6 days ago');
  });

  it('leaves under a minute, and a time ahead of the clock, to the caller', () => {
    expect(formatRelativeTime(ago(10), 'en', now)).toBeNull();
    expect(formatRelativeTime(ago(-10 * 60), 'en', now)).toBeNull();
  });

  it('speaks the language given', () => {
    expect(formatRelativeTime(ago(2 * 24 * 3600), 'de', now)).toBe('vorgestern');
  });
});
