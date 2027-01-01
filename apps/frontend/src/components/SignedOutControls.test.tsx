import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SignedOutControls } from './SignedOutControls';

const auth = vi.hoisted(() => ({ isAuthenticated: false, needsTwoFactorSetup: false }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('./themeToggle', () => ({ ThemeToggle: () => <button>Theme</button> }));
vi.mock('../pwa-install', () => ({ InstallAppButton: () => <button>Install app</button> }));

function open(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SignedOutControls />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  auth.isAuthenticated = false;
  auth.needsTwoFactorSetup = false;
});
afterEach(cleanup);

it('offers the install action next to the theme toggle when signed out', () => {
  open();
  expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Install app' })).toBeInTheDocument();
});
it('keeps the install action out of kiosk mode', () => {
  open('/kiosk/resources/1');
  expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Install app' })).toBeNull();
});
it('leaves both to the app shell once signed in, but not before a required two-factor setup', () => {
  auth.isAuthenticated = true;
  open();
  expect(screen.queryByRole('button')).toBeNull();
  cleanup();
  auth.needsTwoFactorSetup = true;
  open();
  expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
});
