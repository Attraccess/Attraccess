import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import type { LicenseRefusal } from '../../utils/apiError';
import { LicenseRefusalToastDescription } from './LicenseRefusalToastDescription';
import { LicenseRefusalToastTitle } from './LicenseRefusalToastTitle';

afterEach(() => {
  cleanup();
  act(() => useTranslationState.getState().setLanguage('en'));
});

function show(refusal: LicenseRefusal, permissions: string[] | null) {
  const client = new QueryClient();
  client.setQueryData(UseGetCurrentKeyFn(), permissions ? { id: 1, effectivePermissions: permissions } : null);
  render(
    <QueryClientProvider client={client}>
      <LicenseRefusalToastTitle refusal={refusal} />
      <LicenseRefusalToastDescription refusal={refusal} />
    </QueryClientProvider>,
  );
  return client;
}

const refusal = (code: LicenseRefusalCode, details: Partial<LicenseRefusal> = {}): LicenseRefusal => ({
  code,
  modules: [],
  usageLimits: [],
  ...details,
});

const message = () => {
  const element = document.querySelector('[data-cy="license-refusal-message"]');
  if (!element) throw new Error('no license refusal message');
  return element;
};

const ADMIN = ['system.settings.manage'];

describe('license refusal message', () => {
  it.each([
    [refusal(LicenseRefusalCode.KeyNotConfigured), 'No license key is set up', 'Add a license key in the settings'],
    [
      refusal(LicenseRefusalCode.NotValid),
      'None of the license keys is valid, or they could not be checked',
      'Check the license keys in the settings',
    ],
    [
      refusal(LicenseRefusalCode.ModuleMissing, { modules: ['sso'] }),
      'The license does not include sso',
      'Add a license key that includes sso in the settings',
    ],
    [
      refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['resources'] }),
      "The license's usage limit for resources is reached",
      'Check the usage limits of the license keys in the settings',
    ],
  ])('names the cause of %o and links settings managers to the license settings', (value, cause, fix) => {
    show(value, ADMIN);
    expect(screen.getByText('Blocked by the license')).toBeInTheDocument();
    const text = message();
    expect(text).toHaveTextContent(cause);
    expect(text).toHaveTextContent(fix);
    expect(text).not.toHaveTextContent(/try again|Forbidden|LICENSE_/i);
    expect(screen.getByRole('link', { name: 'Open license settings' })).toHaveAttribute('href', '/settings/license');
  });

  it.each([
    [refusal(LicenseRefusalCode.KeyNotConfigured), 'Ask an administrator to add a license key.'],
    [refusal(LicenseRefusalCode.NotValid), 'Ask an administrator to check the license keys.'],
    [
      refusal(LicenseRefusalCode.ModuleMissing, { modules: ['billing'] }),
      'Ask an administrator for a license that includes billing',
    ],
    [
      refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['users'] }),
      'Ask an administrator to raise the usage limit',
    ],
  ])('tells other users to ask an administrator, without a settings link (%o)', (value, fix) => {
    show(value, ['resources.create']);
    expect(message()).toHaveTextContent(fix);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('tells signed-out users to ask an administrator', () => {
    show(refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['users'] }), null);
    expect(message()).toHaveTextContent(
      "The license's usage limit for users is reached, so this action is blocked. Ask an administrator",
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows unknown limit names as given', () => {
    show(refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['wago-devices'] }), ADMIN);
    expect(message()).toHaveTextContent('usage limit for wago-devices is reached');
  });

  it('drops the settings link from an open toast when the user signs out', () => {
    const client = show(refusal(LicenseRefusalCode.KeyNotConfigured), ADMIN);
    expect(screen.getByRole('link', { name: 'Open license settings' })).toBeInTheDocument();
    act(() => client.setQueryData(UseGetCurrentKeyFn(), null));
    expect(screen.queryByRole('link')).toBeNull();
    expect(message()).toHaveTextContent('Ask an administrator to add a license key.');
  });

  it('joins several names as a sentence list and falls back when none is given', () => {
    show(refusal(LicenseRefusalCode.ModuleMissing, { modules: ['sso', 'billing'] }), ADMIN);
    expect(message()).toHaveTextContent('The license does not include sso and billing');
    cleanup();
    show(refusal(LicenseRefusalCode.UsageLimitReached), ['resources.create']);
    expect(message()).toHaveTextContent("The license's usage limit for this feature is reached");
  });

  it('names a switched-off module as the settings do and does not blame the license', () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    show(refusal(LicenseRefusalCode.ModuleDisabled, { modules: ['billing'] }), ADMIN);
    expect(screen.getByText('In den Einstellungen ausgeschaltet')).toBeInTheDocument();
    expect(screen.queryByText('Von der Lizenz blockiert')).toBeNull();
    expect(message()).toHaveTextContent(
      'Das Modul „Zahlungen“ ist in den Einstellungen ausgeschaltet, deshalb ist diese Aktion nicht verfügbar. Schalten Sie es unter Einstellungen > Lizenz ein.',
    );
  });

  it('reads as a sentence for several switched-off modules and for none', () => {
    show(refusal(LicenseRefusalCode.ModuleDisabled, { modules: ['billing', 'sso'] }), ['resources.create']);
    expect(message()).toHaveTextContent(
      /^The module "Billing and SSO" is switched off in the settings, so this action is not available\.$/,
    );
    cleanup();
    show(refusal(LicenseRefusalCode.ModuleDisabled), ['resources.create']);
    expect(message()).toHaveTextContent('The module "unknown" is switched off');
  });

  it('speaks German (Sie-form) with translated limit names', () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    show(refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['resources', 'users'] }), ADMIN);
    expect(screen.getByText('Von der Lizenz blockiert')).toBeInTheDocument();
    expect(message()).toHaveTextContent('Die Nutzungsgrenze der Lizenz für Ressourcen und Benutzer ist erreicht');
    expect(message()).toHaveTextContent('Prüfen Sie die Nutzungsgrenzen');
    expect(screen.getByRole('link', { name: 'Lizenzeinstellungen öffnen' })).toBeInTheDocument();
  });
});
