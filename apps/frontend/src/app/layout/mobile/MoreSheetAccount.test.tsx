import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmableHost, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { Providers } from '@attraccess/ui';
import { useInstallPromptStore, type BeforeInstallPromptEvent } from '../../../pwa-install/installPrompt';
import { MoreSheetAccount } from './MoreSheetAccount';

const state = vi.hoisted(() => ({
  logout: vi.fn(),
  logoutEverywhere: vi.fn(),
  logoutPending: false,
  canLogoutEverywhere: true,
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'amaker', firstName: 'Alex', lastName: 'Maker' },
    logout: state.logout,
    logoutEverywhere: state.logoutEverywhere,
    logoutEverywhereLabel: 'Log out everywhere',
    logoutEverywhereConfirmTitle: 'Log out everywhere?',
    logoutEverywhereConfirmMessage: 'You will be signed out of Attraccess here.',
    logoutUnavailableReason: 'Requires an SSO session',
    logoutPending: state.logoutPending,
    canLogoutEverywhere: state.canLogoutEverywhere,
    logoutPendingLabel: 'Signing out',
    logoutProviderNotice: 'Other apps depend on provider support',
  }),
}));

const onClose = vi.fn();

function CurrentPath() {
  return <output aria-label="Current path">{useLocation().pathname}</output>;
}

function renderAccountRow() {
  render(
    <MemoryRouter initialEntries={['/resources']}>
      <Providers>
        {/* MobileNavigation hosts the menu's confirmations in the app. */}
        <ConfirmableHost>
          <MoreSheetAccount onClose={onClose} />
        </ConfirmableHost>
        <CurrentPath />
      </Providers>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const byCy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement;
const logoutEverywhereItem = () => screen.getByRole('menuitem', { name: /Log out everywhere/ });
const themeItem = () => byCy('mobile-theme-item');
const motionItem = () => byCy('mobile-motion-item');
/** Whether the sheet was closed before `action` ran. */
const closedBefore = (action: { mock: { invocationCallOrder: number[] } }) =>
  onClose.mock.invocationCallOrder[0] < action.mock.invocationCallOrder[0];

beforeEach(() => {
  onClose.mockClear();
  state.logout.mockClear();
  state.logoutEverywhere.mockClear();
  state.logoutPending = false;
  state.canLogoutEverywhere = true;
  useTranslationState.setState({ language: 'en' });
  useInstallPromptStore.setState({ deferredPrompt: null });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  // A failed win98 or dark-design test must not leave its skin or class on the shared <html> element.
  delete document.documentElement.dataset.skin;
  document.documentElement.className = '';
});

describe('"More" sheet account row', () => {
  it('links the user to the account page and closes the sheet', async () => {
    const user = renderAccountRow();

    const account = byCy('mobile-account-link');
    expect(account).toHaveTextContent('AM');
    expect(account).toHaveTextContent('Alex Maker');
    expect(account).toHaveTextContent('Account & security');
    await user.click(account);

    expect(screen.getByLabelText('Current path')).toHaveTextContent('/account');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows only the account link, a labelled logout button and the menu in the row', () => {
    renderAccountRow();

    const row = byCy('mobile-account-link').parentElement as HTMLElement;
    expect(
      Array.from(row.querySelectorAll('a, button, [role="button"]'), (control) => control.getAttribute('data-cy')),
    ).toEqual(['mobile-account-link', 'mobile-logout-button', 'mobile-overflow-button']);
    expect(byCy('mobile-logout-button')).toHaveTextContent('Logout');
    expect(byCy('mobile-logout-button')).toHaveAccessibleName('Logout');
    expect(byCy('mobile-overflow-button')).toHaveAccessibleName('More options');
  });

  it('cycles the design from light to dark to system in the menu, which stays open', async () => {
    localStorage.setItem('heroui-theme', 'light');
    const user = renderAccountRow();
    await user.click(byCy('mobile-overflow-button'));

    expect(themeItem()).toHaveAccessibleName('Design (Light)');
    await user.click(themeItem());
    expect(themeItem()).toHaveAccessibleName('Design (Dark)');
    await user.click(themeItem());
    expect(themeItem()).toHaveAccessibleName('Design (System)');
    await user.click(themeItem());
    expect(themeItem()).toHaveAccessibleName('Design (Light)');
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('cycles the design by keyboard without closing the menu', async () => {
    localStorage.setItem('heroui-theme', 'light');
    const user = renderAccountRow();
    await user.click(byCy('mobile-overflow-button'));

    themeItem().focus();
    await user.keyboard('{Enter}');

    expect(themeItem()).toHaveAccessibleName('Design (Dark)');
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('offers the Windows 98 design after system once the Konami code has unlocked it', async () => {
    localStorage.setItem('heroui-theme', 'system');
    const user = renderAccountRow();

    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}ba');
    await user.click(byCy('mobile-overflow-button'));
    expect(themeItem()).toHaveAccessibleName('Design (System)');
    await user.click(themeItem());
    expect(themeItem()).toHaveAccessibleName('Design (Windows 98)');
    expect(document.documentElement.dataset.skin).toBe('win98');
    await user.click(themeItem());
    expect(themeItem()).toHaveAccessibleName('Design (Light)');
    expect(document.documentElement.dataset.skin).toBeUndefined();
  });

  it('cycles motion from system to full, calm, off and back in the menu, which stays open', async () => {
    const user = renderAccountRow();
    await user.click(byCy('mobile-overflow-button'));

    expect(motionItem()).toHaveAccessibleName('Motion (System)');
    for (const variant of ['Full', 'Calm', 'Off', 'System']) {
      await user.click(motionItem());
      expect(motionItem()).toHaveAccessibleName(`Motion (${variant})`);
    }
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('switches between English and German, checking the current language', async () => {
    const user = renderAccountRow();
    await user.click(byCy('mobile-overflow-button'));

    expect(within(screen.getByRole('group', { name: 'Language' })).getAllByRole('menuitemradio')).toHaveLength(2);
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'Deutsch' })).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByRole('menuitemradio', { name: 'Deutsch' }));

    expect(byCy('mobile-logout-button')).toHaveTextContent('Abmelden');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await user.click(byCy('mobile-overflow-button'));
    expect(screen.getByRole('menuitemradio', { name: 'Deutsch' })).toHaveAttribute('aria-checked', 'true');
    expect(themeItem()).toHaveAccessibleName(/^Darstellung \(/);
    await user.click(screen.getByRole('menuitemradio', { name: 'Englisch' }));

    expect(byCy('mobile-logout-button')).toHaveTextContent('Logout');
  });

  it('lists the settings first and the account actions after them', async () => {
    useInstallPromptStore.setState({
      deferredPrompt: Object.assign(new Event('beforeinstallprompt'), {
        prompt: vi.fn(() => Promise.resolve()),
        userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' }),
      }) as BeforeInstallPromptEvent,
    });
    const user = renderAccountRow();
    await user.click(byCy('mobile-overflow-button'));

    const items = Array.from(screen.getByRole('menu').querySelectorAll('[role^="menuitem"]'), (item) =>
      item.getAttribute('data-cy'),
    );
    expect(items).toEqual([
      'mobile-theme-item',
      'mobile-motion-item',
      'mobile-language-en',
      'mobile-language-de',
      'mobile-install-app',
      'mobile-logout-everywhere-button',
    ]);
  });

  it('logs out directly and keeps the sheet open to show it is pending', async () => {
    const user = renderAccountRow();

    await user.click(byCy('mobile-logout-button'));

    expect(state.logout).toHaveBeenCalledOnce();
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('disables both ways to log out while logging out is pending', async () => {
    state.logoutPending = true;
    const user = renderAccountRow();

    expect(byCy('mobile-logout-button')).toBeDisabled();
    expect(byCy('mobile-logout-button')).toHaveTextContent('Signing out');
    expect(byCy('mobile-logout-button')).toHaveAccessibleName('Signing out');
    await user.click(byCy('mobile-overflow-button'));
    expect(logoutEverywhereItem()).toHaveAttribute('aria-disabled', 'true');
  });

  it('logs out everywhere from the overflow menu, also by keyboard', async () => {
    const user = renderAccountRow();

    await user.click(byCy('mobile-overflow-button'));
    expect(screen.getByText('Other apps depend on provider support')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Install app' })).not.toBeInTheDocument();
    logoutEverywhereItem().focus();
    await user.keyboard('{Enter}');

    // The confirmation outlives the closed menu.
    const dialog = await screen.findByRole('alertdialog', { name: 'Log out everywhere?' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Log out everywhere' }));

    expect(state.logoutEverywhere).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not log out everywhere when the confirmation is cancelled', async () => {
    const user = renderAccountRow();

    await user.click(byCy('mobile-overflow-button'));
    await user.click(logoutEverywhereItem());
    const dialog = await screen.findByRole('alertdialog', { name: 'Log out everywhere?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
  });

  it('explains why logging out everywhere is unavailable', async () => {
    state.canLogoutEverywhere = false;
    const user = renderAccountRow();

    await user.click(byCy('mobile-overflow-button'));

    expect(logoutEverywhereItem()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Requires an SSO session')).toBeInTheDocument();
  });

  it('offers "Install app" while the browser can install Attraccess, closing the sheet first', async () => {
    const prompt = vi.fn(() => Promise.resolve());
    useInstallPromptStore.setState({
      deferredPrompt: Object.assign(new Event('beforeinstallprompt'), {
        prompt,
        userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' }),
      }) as BeforeInstallPromptEvent,
    });
    const user = renderAccountRow();

    await user.click(byCy('mobile-overflow-button'));
    await user.click(screen.getByRole('menuitem', { name: 'Install app' }));

    expect(prompt).toHaveBeenCalledOnce();
    expect(closedBefore(prompt)).toBe(true);
  });
});
