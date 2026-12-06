import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { Providers, useAppTheme } from './Providers';

const konami = '{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}ba';

const swipes: Record<string, [number, number]> = { up: [0, -80], down: [0, 80], left: [-80, 0], right: [80, 0] };

/** One finger touch on the page that moves by (dx, dy) and lifts. */
function touch(dx: number, dy: number) {
  fireEvent.touchStart(window, { touches: [{ clientX: 150, clientY: 300 }] });
  fireEvent.touchEnd(window, { touches: [], changedTouches: [{ clientX: 150 + dx, clientY: 300 + dy }] });
}

function swipeKonami() {
  for (const direction of ['up', 'up', 'down', 'down', 'left', 'right', 'left', 'right']) touch(...swipes[direction]);
  touch(0, 0);
  touch(2, 1);
}

function Appearance() {
  const { theme, resolvedTheme, setTheme, win98Unlocked } = useAppTheme();
  return (
    <>
      <output aria-label="Appearance">
        {theme} {resolvedTheme} {win98Unlocked ? 'unlocked' : 'locked'}
      </output>
      <button type="button" onClick={() => setTheme('win98')}>
        Windows 98
      </button>
      <button type="button" onClick={() => setTheme('dark')}>
        Dark
      </button>
    </>
  );
}

function renderApp() {
  return render(
    <Providers>
      <Appearance />
    </Providers>,
  );
}

const appearance = () => screen.getByLabelText('Appearance');

describe('Windows 98 design easter egg', () => {
  beforeEach(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      ...media,
      matches: false,
      addEventListener: media.addEventListener.bind(media),
      removeEventListener: media.removeEventListener.bind(media),
    });
    localStorage.clear();
    localStorage.setItem('heroui-theme', 'dark');
    delete document.documentElement.dataset.skin;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    delete document.documentElement.dataset.skin;
  });

  it('only unlocks the design with the Konami code, without switching to it', async () => {
    const user = userEvent.setup();
    renderApp();
    expect(appearance()).toHaveTextContent('dark dark locked');

    await user.keyboard(konami);
    expect(appearance()).toHaveTextContent('dark dark unlocked');
    expect(document.documentElement.dataset.skin).toBeUndefined();
    expect(localStorage.getItem('attraccess-win98-unlocked')).toBe('true');

    // Entering the code again does not lock it.
    await user.keyboard(konami);
    expect(appearance()).toHaveTextContent('dark dark unlocked');
  });

  it('keeps the design unlocked on the next visit', () => {
    localStorage.setItem('attraccess-win98-unlocked', 'true');
    renderApp();

    expect(appearance()).toHaveTextContent('dark dark unlocked');
  });

  it('shows the design in the light theme and remembers it as the theme setting', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole('button', { name: 'Windows 98' }));
    expect(document.documentElement.dataset.skin).toBe('win98');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(appearance()).toHaveTextContent('win98 light unlocked');
    expect(localStorage.getItem('heroui-theme')).toBe('win98');

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.skin).toBeUndefined();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('starts in the design a previous visit chose', () => {
    localStorage.setItem('heroui-theme', 'win98');
    renderApp();

    expect(document.documentElement.dataset.skin).toBe('win98');
    expect(appearance()).toHaveTextContent('win98 light unlocked');
  });

  it('still recognises the code after stray keys and an extra Up', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.keyboard(`x{ArrowUp}${konami}`);
    expect(appearance()).toHaveTextContent('unlocked');
  });

  it('recognises the code typed with a capital B and A', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}BA');
    expect(appearance()).toHaveTextContent('unlocked');
  });

  it('stores the unlock when a saved Windows 98 choice is found without it', async () => {
    localStorage.setItem('heroui-theme', 'win98');
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(appearance()).toHaveTextContent('dark dark unlocked');
    expect(localStorage.getItem('attraccess-win98-unlocked')).toBe('true');
  });

  it('follows an unlock made in another tab', () => {
    renderApp();

    localStorage.setItem('attraccess-win98-unlocked', 'true');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'attraccess-win98-unlocked', newValue: 'true' }));
    });
    expect(appearance()).toHaveTextContent('unlocked');
  });

  it('ignores an incomplete code', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}b');
    expect(appearance()).toHaveTextContent('locked');
    expect(appearance()).not.toHaveTextContent('unlocked');
  });

  it('unlocks on a touch screen with the code swiped and then tapped twice', () => {
    renderApp();

    swipeKonami();
    expect(appearance()).toHaveTextContent('unlocked');
  });

  it('does not count a diagonal swipe as an arrow', () => {
    renderApp();

    for (const direction of ['up', 'up', 'down', 'down', 'left', 'right', 'left']) touch(...swipes[direction]);
    touch(80, 70);
    touch(0, 0);
    touch(0, 0);
    expect(appearance()).not.toHaveTextContent('unlocked');
  });
});
