import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { UseGetCurrentKeyFn, useGetLicenseInformation } from '@attraccess/react-query-client';
import { ModuleLicenseGate } from './ModuleLicenseGate';

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetLicenseInformation: vi.fn(),
}));

afterEach(() => {
  cleanup();
  act(() => useTranslationState.getState().setLanguage('en'));
});

type License = { valid: boolean; reason?: string; modules: string[] };

function mockLicense(license: License | undefined, state: { isPending?: boolean; failureCount?: number } = {}) {
  vi.mocked(useGetLicenseInformation).mockReturnValue({
    data: license,
    isPending: state.isPending ?? false,
    failureCount: state.failureCount ?? 0,
  } as ReturnType<typeof useGetLicenseInformation>);
}

const ADMIN = ['system.settings.manage'];

function show(permissions: string[] = ADMIN, module = 'attractap') {
  const client = new QueryClient();
  client.setQueryData(UseGetCurrentKeyFn(), { id: 1, effectivePermissions: permissions });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ModuleLicenseGate module={module} title="Attractaps">
          <div data-testid="content" />
        </ModuleLicenseGate>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const state = (module = 'attractap') => document.querySelector(`[data-cy="${module}-not-licensed"]`);

describe('ModuleLicenseGate', () => {
  it('renders the page when the license is valid and includes the module', () => {
    mockLicense({ valid: true, modules: ['attractap'] });
    show();
    expect(screen.getByTestId('content')).toBeInTheDocument();
    expect(state()).toBeNull();
  });

  it('renders nothing while the license loads', () => {
    mockLicense(undefined, { isPending: true });
    show();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(state()).toBeNull();
  });

  it('keeps the page when the license cannot be read, so the API decides', () => {
    mockLicense(undefined);
    show();
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('keeps the page as soon as the first license request fails, without waiting for the retries', () => {
    mockLicense(undefined, { isPending: true, failureCount: 1 });
    show();
    expect(screen.getByTestId('content')).toBeInTheDocument();
    expect(state()).toBeNull();
  });

  it('names the missing module and links settings managers to the license settings', () => {
    mockLicense({ valid: true, modules: ['billing'] });
    show();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(screen.getByText('Attractaps')).toBeInTheDocument();
    expect(screen.getByText('Not included in your license')).toBeInTheDocument();
    expect(state()).toHaveTextContent(
      'The license does not include Attractap, so this page is not available. Add a license key that includes Attractap in the settings.',
    );
    expect(screen.getByRole('link', { name: 'Open license settings' })).toHaveAttribute('href', '/settings/general');
  });

  it('tells other users to ask an administrator, without a link', () => {
    mockLicense({ valid: true, modules: [] });
    show(['resources.update'], 'billing');
    expect(state('billing')).toHaveTextContent(
      'The license does not include Billing, so this page is not available. Ask an administrator for a license that includes Billing.',
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows an unknown module by its key', () => {
    mockLicense({ valid: true, modules: [] });
    show(ADMIN, 'wago');
    expect(state('wago')).toHaveTextContent('The license does not include wago');
  });

  it('says that no key is set up, before any missing module', () => {
    mockLicense({ valid: false, reason: 'LICENSE_KEY_NOT_CONFIGURED', modules: [] });
    show();
    expect(screen.getByText('No license key set up')).toBeInTheDocument();
    expect(state()).toHaveTextContent('No license key is set up, so this page is not available. Add a license key');
  });

  it('says that the license is not valid, even if it still lists the module', () => {
    mockLicense({ valid: false, reason: 'Expired', modules: ['attractap'] });
    show(['resources.update']);
    expect(screen.queryByTestId('content')).toBeNull();
    expect(screen.getByText('The license is not valid')).toBeInTheDocument();
    expect(state()).toHaveTextContent('Ask an administrator to check the license keys.');
  });

  it('speaks German with translated module names', () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    mockLicense({ valid: true, modules: [] });
    show(ADMIN, 'maintenance');
    expect(screen.getByText('Nicht in deiner Lizenz enthalten')).toBeInTheDocument();
    expect(state('maintenance')).toHaveTextContent('Die Lizenz enthält Wartung nicht, deshalb ist diese Seite nicht');
    expect(screen.getByRole('link', { name: 'Lizenzeinstellungen öffnen' })).toBeInTheDocument();
  });
});
