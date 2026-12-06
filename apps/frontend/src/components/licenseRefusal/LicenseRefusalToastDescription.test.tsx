import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import type { LicenseRefusal } from '../../utils/apiError';
import { LicenseRefusalToastDescription } from './LicenseRefusalToastDescription';
import { LicenseRefusalToastTitle } from './LicenseRefusalToastTitle';

afterEach(() => cleanup());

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
      'not valid or could not be checked',
      'Check the license keys in the settings',
    ],
    [
      refusal(LicenseRefusalCode.ModuleMissing, { modules: ['sso'] }),
      'Your license does not include sso',
      'Add a license key that includes it',
    ],
    [
      refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['resources'] }),
      "Your license's limit of resources is reached",
      'Check the license limits in the settings',
    ],
  ])('names the cause of %o and links settings managers to the license settings', (value, cause, fix) => {
    show(value, ADMIN);
    expect(screen.getByText('Blocked by the license')).toBeInTheDocument();
    const text = message();
    expect(text).toHaveTextContent(cause);
    expect(text).toHaveTextContent(fix);
    expect(text).not.toHaveTextContent(/try again|Forbidden|LICENSE_/i);
    expect(screen.getByRole('link', { name: 'Open license settings' })).toHaveAttribute('href', '/settings/general');
  });

  it.each([
    [refusal(LicenseRefusalCode.KeyNotConfigured), 'Ask an administrator to add a license key.'],
    [refusal(LicenseRefusalCode.NotValid), 'Ask an administrator to check the license keys.'],
    [refusal(LicenseRefusalCode.ModuleMissing, { modules: ['billing'] }), 'Ask an administrator for a license'],
    [refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['users'] }), 'Ask an administrator to raise'],
  ])('tells other users to ask an administrator, without a settings link (%o)', (value, fix) => {
    show(value, ['resources.create']);
    expect(message()).toHaveTextContent(fix);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('tells signed-out users to ask an administrator', () => {
    show(refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['users'] }), null);
    expect(message()).toHaveTextContent(
      "Your license's limit of users is reached, so this action is blocked. Ask an administrator",
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows unknown limit names as given', () => {
    show(refusal(LicenseRefusalCode.UsageLimitReached, { usageLimits: ['wago-devices'] }), ADMIN);
    expect(message()).toHaveTextContent('limit of wago-devices is reached');
  });

  it('drops the settings link from an open toast when the user signs out', () => {
    const client = show(refusal(LicenseRefusalCode.KeyNotConfigured), ADMIN);
    expect(screen.getByRole('link', { name: 'Open license settings' })).toBeInTheDocument();
    act(() => client.setQueryData(UseGetCurrentKeyFn(), null));
    expect(screen.queryByRole('link')).toBeNull();
    expect(message()).toHaveTextContent('Ask an administrator to add a license key.');
  });
});
