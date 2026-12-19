import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { useRelativeTime } from './useRelativeTime';

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

describe('useRelativeTime', () => {
  afterEach(() => useTranslationState.setState({ language: 'en' }));

  it('formats like the dashboard: whole units, "just now" under a minute and for a time slightly ahead', () => {
    useTranslationState.setState({ language: 'en' });
    const { result } = renderHook(() => useRelativeTime());

    expect(result.current(ago(10_000))).toBe('just now');
    expect(result.current(ago(-30_000))).toBe('just now');
    expect(result.current(ago(5 * 60_000 + 10_000))).toBe('5 minutes ago');
    // 1 h 59 min is "1 hour ago", not "2".
    expect(result.current(ago(119 * 60_000))).toBe('1 hour ago');
  });

  it('speaks the interface language', () => {
    useTranslationState.setState({ language: 'de' });
    const { result } = renderHook(() => useRelativeTime());

    expect(result.current(ago(10_000))).toBe('gerade eben');
    expect(result.current(ago(2 * 3600_000 + 60_000))).toBe('vor 2 Stunden');
  });
});
