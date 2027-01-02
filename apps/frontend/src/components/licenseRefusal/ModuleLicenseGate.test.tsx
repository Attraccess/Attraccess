import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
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

type License = { valid: boolean; reason?: string; modules: string[]; disabledModules?: string[] };

function mockLicense(
  license: License | undefined,
  state: { isPending?: boolean; failureCount?: number; fetchStatus?: 'fetching' | 'paused' | 'idle' } = {},
) {
  vi.mocked(useGetLicenseInformation).mockReturnValue({
    data: license,
    isPending: state.isPending ?? false,
    failureCount: state.failureCount ?? 0,
    isFetchedAfterMount: false,
    fetchStatus: state.fetchStatus ?? (state.isPending ? 'fetching' : 'idle'),
  } as ReturnType<typeof useGetLicenseInformation>);
}

const ADMIN = ['system.settings.manage'];

function show(permissions: string[] = ADMIN, module = 'attractap', client = new QueryClient(), backTo?: string) {
  client.setQueryData(UseGetCurrentKeyFn(), { id: 1, effectivePermissions: permissions });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ModuleLicenseGate module={module} title="Attractaps" backTo={backTo}>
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

  it('keeps the page while the license request waits for the network (offline)', () => {
    mockLicense(undefined, { isPending: true, fetchStatus: 'paused' });
    show();
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('keeps the page mounted when a failed license query is fetched again (e.g. on window focus)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let resolveRefetch: () => void = () => undefined;
    let calls = 0;
    const queryFn = () => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error('license-data failed'));
      return new Promise<never>((_, reject) => {
        resolveRefetch = () => reject(new Error('license-data failed again'));
      });
    };
    vi.mocked(useGetLicenseInformation).mockImplementation(
      () => useQuery({ queryKey: ['license-gate-test'], queryFn }) as ReturnType<typeof useGetLicenseInformation>,
    );
    const mounted = vi.fn();
    function Content() {
      useState(mounted);
      return <div data-testid="content" />;
    }
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ModuleLicenseGate module="attractap">
            <Content />
          </ModuleLicenseGate>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByTestId('content');
    // The refetch stays in flight: the query is `pending` again with `failureCount` 0, as on a window focus.
    act(() => void client.refetchQueries({ queryKey: ['license-gate-test'] }));
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.getByTestId('content')).toBeInTheDocument();
    await act(async () => resolveRefetch());
    expect(screen.getByTestId('content')).toBeInTheDocument();
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  it('waits for the license when only an earlier error is cached (e.g. the 401 while signed out)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await client
      .fetchQuery({ queryKey: ['license-gate-stale'], queryFn: () => Promise.reject(new Error('401')) })
      .catch(() => undefined);
    vi.mocked(useGetLicenseInformation).mockImplementation(
      () =>
        useQuery({
          queryKey: ['license-gate-stale'],
          queryFn: () => new Promise<never>(() => undefined),
        }) as ReturnType<typeof useGetLicenseInformation>,
    );
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ModuleLicenseGate module="attractap">
            <div data-testid="content" />
          </ModuleLicenseGate>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(client.getQueryState(['license-gate-stale'])?.errorUpdateCount).toBe(1);
    await waitFor(() => expect(client.getQueryState(['license-gate-stale'])?.fetchStatus).toBe('fetching'));
    expect(screen.queryByTestId('content')).toBeNull();
  });

  it('names the missing module and links settings managers to the license settings', () => {
    mockLicense({ valid: true, modules: ['billing'] });
    show();
    expect(screen.queryByTestId('content')).toBeNull();
    expect(screen.getByText('Attractaps')).toBeInTheDocument();
    expect(screen.getByText('Not included in the license')).toBeInTheDocument();
    expect(state()).toHaveTextContent(
      'The license does not include Attractap, so this page is not available. Add a license key that includes Attractap in the settings.',
    );
    expect(screen.getByRole('link', { name: 'Open license settings' })).toHaveAttribute('href', '/settings/license');
  });

  it("keeps the page header's back button", () => {
    mockLicense({ valid: true, modules: [] });
    show(ADMIN, 'attractap', new QueryClient(), '/attractap/readers');
    expect(screen.getByRole('button', { name: 'Go back' })).toBeInTheDocument();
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
    show(ADMIN, 'mystery');
    expect(state('mystery')).toHaveTextContent('The license does not include mystery');
  });

  it('tells settings managers that a module is switched off, with the link to switch it on', () => {
    mockLicense({ valid: true, modules: [], disabledModules: ['billing'] });
    show(ADMIN, 'billing');
    expect(screen.queryByTestId('content')).toBeNull();
    expect(screen.getByText('Switched off in the settings')).toBeInTheDocument();
    expect(state('billing')).toHaveTextContent('The module "Billing" is switched off in the settings');
    expect(screen.getByRole('link', { name: 'Open license settings' })).toHaveAttribute('href', '/settings/license');
  });

  it('shows everyone else the "Not found" page for a switched-off module', () => {
    mockLicense({ valid: true, modules: [], disabledModules: ['billing'] });
    show(['resources.update'], 'billing');
    expect(screen.queryByTestId('content')).toBeNull();
    expect(state('billing')).toBeNull();
    expect(screen.queryByText('Attractaps')).toBeNull();
    expect(document.querySelector('[data-cy="not-found"]')).toBeInTheDocument();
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
    expect(screen.getByText('Nicht in der Lizenz enthalten')).toBeInTheDocument();
    expect(state('maintenance')).toHaveTextContent('Die Lizenz enthält Wartung nicht, deshalb ist diese Seite nicht');
    expect(screen.getByRole('link', { name: 'Lizenzeinstellungen öffnen' })).toBeInTheDocument();
  });
});
