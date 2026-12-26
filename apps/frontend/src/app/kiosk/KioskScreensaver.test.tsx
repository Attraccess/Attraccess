import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KioskScreensaver } from './KioskScreensaver';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const showIdle = () => {
  const { container } = render(<KioskScreensaver enabled />);
  act(() => void vi.advanceTimersByTime(30_000));
  return container;
};

it('says that the screen is locked', () => {
  showIdle();
  expect(screen.getByText('Locked by')).toBeTruthy();
});

it('does not say so in the app for iPad, which also shows it while the iPad is open', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPad) AttraccessCompanionIpad');
  const container = showIdle();
  expect(container.firstChild).not.toBeNull();
  expect(screen.queryByText('Locked by')).toBeNull();
});
