import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import usePluginState, { PluginManifestWithPlugin } from '../app/plugins/plugin.state';
import { SignedOutControls } from './SignedOutControls';

const auth = vi.hoisted(() => ({ isAuthenticated: false, needsTwoFactorSetup: false }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('./themeToggle', () => ({ ThemeToggle: () => <button>Theme</button> }));
vi.mock('./LanguageSwitch', () => ({ LanguageSwitch: () => <button>Language</button> }));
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
  usePluginState.setState({ plugins: [] });
});
afterEach(cleanup);

it('offers the install action next to the theme toggle when signed out', () => {
  open();
  expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^Language/ })).toHaveLength(1);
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
it('keeps off plugin pages without the app shell, such as a status wall', () => {
  const plugin = { getRoutes: () => [{ path: '/wall/:id', noLayout: true }, { path: '/list' }] };
  usePluginState.setState({ plugins: [{ plugin } as unknown as PluginManifestWithPlugin] });
  open('/wall/1');
  expect(screen.queryByRole('button')).toBeNull();
  cleanup();
  open('/list');
  expect(screen.getByRole('button', { name: 'Theme' })).toBeInTheDocument();
});
