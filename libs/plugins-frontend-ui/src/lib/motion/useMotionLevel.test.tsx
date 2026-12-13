import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { MotionLevelSync } from './MotionLevelSync';
import { useMotionLevel } from './useMotionLevel';

let reduced = false;
const mediaListeners = new Set<() => void>();

function Probe() {
  const { setting, level, setSetting } = useMotionLevel();
  return (
    <>
      <output aria-label="motion">{`${setting} ${level}`}</output>
      <button onClick={() => setSetting('calm')}>calm</button>
      <MotionLevelSync />
    </>
  );
}

beforeEach(() => {
  reduced = false;
  mediaListeners.clear();
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced;
    },
    addEventListener: (_: string, l: () => void) => mediaListeners.add(l),
    removeEventListener: (_: string, l: () => void) => mediaListeners.delete(l),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.motion;
});

describe('useMotionLevel', () => {
  it('resolves System live from the OS switch and writes data-motion', () => {
    render(<Probe />);
    expect(screen.getByLabelText('motion')).toHaveTextContent('system full');
    expect(document.documentElement.dataset.motion).toBe('full');
    act(() => {
      reduced = true;
      mediaListeners.forEach((l) => l());
    });
    expect(screen.getByLabelText('motion')).toHaveTextContent('system off');
    expect(document.documentElement.dataset.motion).toBe('off');
  });

  it('stores an explicit choice, which beats the OS switch', () => {
    reduced = true;
    render(<Probe />);
    act(() => screen.getByText('calm').click());
    expect(localStorage.getItem('attraccess-motion')).toBe('calm');
    expect(document.documentElement.dataset.motion).toBe('calm');
  });

  it('syncs across tabs through the storage event', () => {
    render(<Probe />);
    act(() => {
      localStorage.setItem('attraccess-motion', 'off');
      window.dispatchEvent(new StorageEvent('storage', { key: 'attraccess-motion', newValue: 'off' }));
    });
    expect(screen.getByLabelText('motion')).toHaveTextContent('off off');
  });

  it('keeps working when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<Probe />);
    expect(screen.getByLabelText('motion')).toHaveTextContent('system full');
    act(() => screen.getByText('calm').click());
    expect(screen.getByLabelText('motion')).toHaveTextContent('calm calm');
    vi.restoreAllMocks();
  });
});
