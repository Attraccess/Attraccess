import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LicenseMissingBanner } from './index';

interface License {
  valid: boolean;
  reason?: string;
}
type RefetchInterval = (query: { state: { data?: License } }) => number | false;

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  license: undefined as { valid: boolean; reason?: string } | undefined,
  licenseServer: undefined as { enabled: boolean; instanceId: string | null } | undefined,
  licenseOptions: undefined as unknown,
  serverOptions: undefined as unknown,
  serverStatusReads: 0,
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('../toastProvider', () => ({ useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: (_client: unknown, _key: unknown, options: unknown) => {
    state.licenseOptions = options;
    return { data: state.license };
  },
  useGetLicenseServerStatus: (_client: unknown, _key: unknown, options: unknown) => {
    state.serverOptions = options;
    state.serverStatusReads++;
    return { data: state.licenseServer };
  },
  useGetSystemSettings: () => ({ data: { app: { url: 'https://space.example' } } }),
}));

const show = () =>
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<LicenseMissingBanner />} />
        <Route path="/settings/general" element={<div>License settings</div>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  state.permissions = ['system.settings.manage'];
  state.license = { valid: false, reason: 'LICENSE_KEY_NOT_CONFIGURED' };
  state.licenseServer = { enabled: true, instanceId: 'inst-1' };
  state.serverStatusReads = 0;
});

describe('LicenseMissingBanner', () => {
  it('tells administrators what is blocked and how to get a license, without a way to close it', async () => {
    show();

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('No license is set up');
    expect(banner).toHaveTextContent('New machines, more users and readers are blocked.');
    expect(banner).toHaveTextContent('Request a license with your Instance ID inst-1, or enter a key.');
    const mail = decodeURIComponent(screen.getByRole('link', { name: 'Write email' }).getAttribute('href') ?? '');
    expect(mail).toContain('Instance ID: inst-1');
    expect(mail).toContain('Address: https://space.example');
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Copy Instance ID',
      'Open license settings',
    ]);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Open license settings' }));
    expect(screen.getByText('License settings')).toBeInTheDocument();
  });

  it.each([
    ['there is none', { enabled: true, instanceId: null }],
    ['the license server is off', { enabled: false, instanceId: 'inst-1' }],
  ])('leaves the Instance ID out when %s', (_case, licenseServer) => {
    state.licenseServer = licenseServer;
    show();

    expect(screen.getByRole('status')).not.toHaveTextContent('Instance ID');
    expect(screen.getByRole('link', { name: 'Write email' }).getAttribute('href')).not.toContain('inst-1');
    expect(screen.getByRole('link', { name: 'Write email' }).getAttribute('href')).not.toContain('null');
    expect(screen.queryByRole('button', { name: 'Copy Instance ID' })).toBeNull();
  });

  it('only points everyone else to an administrator', () => {
    state.permissions = [];
    show();

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('An administrator has to add a license.');
    expect(banner).not.toHaveTextContent('inst-1');
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(state.serverStatusReads).toBe(0);
  });

  it('says that the license is not valid when keys are stored', () => {
    state.license = { valid: false, reason: 'Expired' };
    show();
    expect(screen.getByRole('status')).toHaveTextContent('The license is not valid');
    expect(screen.queryByText('No license is set up')).toBeNull();
    cleanup();

    state.permissions = [];
    show();
    expect(screen.getByRole('status')).toHaveTextContent('An administrator has to check the license.');
  });

  it.each([
    ['with a valid license', { valid: true }],
    ['while the license is loading or could not be read', undefined],
  ])('shows nothing %s', (_case, license) => {
    state.license = license;
    const { container } = show();
    expect(container).toBeEmptyDOMElement();
  });

  it('looks for a license at least once a minute, and later whether it is still valid', () => {
    show();
    const { refetchInterval } = state.licenseOptions as { refetchInterval: RefetchInterval };
    expect(refetchInterval({ state: { data: { valid: false } } })).toBeLessThanOrEqual(60_000);
    expect(refetchInterval({ state: { data: { valid: true } } })).toBeLessThanOrEqual(300_000);
  });

  it('looks for the Instance ID until the instance is registered', () => {
    show();
    const { refetchInterval } = state.serverOptions as {
      refetchInterval: (query: { state: { data?: { enabled: boolean; instanceId: string | null } } }) => number | false;
    };
    expect(refetchInterval({ state: {} })).toBeLessThanOrEqual(60_000);
    expect(refetchInterval({ state: {} })).not.toBe(false);
    expect(refetchInterval({ state: { data: { enabled: true, instanceId: null } } })).toBeLessThanOrEqual(60_000);
    expect(refetchInterval({ state: { data: { enabled: true, instanceId: 'inst-1' } } })).toBe(false);
    expect(refetchInterval({ state: { data: { enabled: false, instanceId: null } } })).toBe(false);
  });
});
