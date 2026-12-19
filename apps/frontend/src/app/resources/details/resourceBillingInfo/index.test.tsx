import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useListResourceMeters,
  useGetBillingBalance,
  useGetBillingConfiguration,
  useGetResourceBillingConfiguration,
  useGetLicenseInformation,
  useGetOneResourceById,
} from '@attraccess/react-query-client';
import { ResourceBillingInfo } from './index';
import en from './en.json';
import de from './de.json';

const userView = () => document.querySelector('[data-cy="resource-billing-user"]');

const auth = vi.hoisted(() => ({ canManageBilling: true, billingFactor: undefined as number | undefined }));

vi.mock('@attraccess/react-query-client', () => ({
  useListResourceMeters: vi.fn(),
  useGetBillingBalance: vi.fn(),
  useGetBillingConfiguration: vi.fn(),
  useGetResourceBillingConfiguration: vi.fn(),
  useGetLicenseInformation: vi.fn(),
  useGetOneResourceById: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (async () => {
    const translations = (await import('./en.json')).default as Record<string, unknown>;
    const resolve = (key: string): string | undefined =>
      key
        .split('.')
        .reduce<unknown>(
          (acc, part) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
          translations,
        ) as string | undefined;
    const t = (key: string, params?: Record<string, string | number>) => {
      let out = resolve(key) ?? key;
      for (const [name, value] of Object.entries(params ?? {})) {
        out = out.replaceAll(`{{${name}}}`, String(value));
      }
      return out;
    };
    return {
      useTranslations: () => ({ t, tExists: (key: string) => resolve(key) !== undefined }),
      useTranslationState: () => ({ language: 'en' }),
      useNumberFormatter: () => (value: number) => String(value),
    };
  })()),
}));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, billingFactor: auth.billingFactor },
    isAuthenticated: true,
    hasPermission: () => auth.canManageBilling,
  }),
}));
vi.mock('./metering/LiveSessionBilling', () => ({ LiveSessionBilling: () => <i data-testid="live-session" /> }));
vi.mock('./metering/MeterNotices', () => ({
  MeterSetupNotice: () => <i data-testid="meter-notice" />,
  EnergySettlementNotices: () => <i data-testid="settlement-notice" />,
}));
vi.mock('./editor', () => ({
  ResourceBillingInfoEditor: ({ children }: { children: (onOpen: () => void) => ReactNode }) => (
    <>{children(vi.fn())}</>
  ),
}));

function mockData() {
  vi.mocked(useListResourceMeters).mockReturnValue({
    data: [{ id: 1, name: 'Heartbeats', creditsPerUnit: 30 }],
  } as never);
  vi.mocked(useGetBillingConfiguration).mockReturnValue({
    data: { currency: 'credits', minorUnit: 2 },
  } as ReturnType<typeof useGetBillingConfiguration>);
  vi.mocked(useGetResourceBillingConfiguration).mockReturnValue({
    data: {
      configuration: { creditsPerUsage: 100, creditsPerMinute: 200, creditsPerOperatingMinute: 300 },
      additionalItems: [],
    },
  } as ReturnType<typeof useGetResourceBillingConfiguration>);
  vi.mocked(useGetOneResourceById).mockReturnValue({
    data: { type: 'machine' },
  } as ReturnType<typeof useGetOneResourceById>);
  vi.mocked(useGetLicenseInformation).mockReturnValue({
    data: { valid: true, modules: ['billing'] },
  } as ReturnType<typeof useGetLicenseInformation>);
  vi.mocked(useGetBillingBalance).mockReturnValue({
    data: { value: 10000 },
  } as ReturnType<typeof useGetBillingBalance>);
}

describe('ResourceBillingInfo operating-minute billing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.canManageBilling = true;
    auth.billingFactor = undefined;
    mockData();
  });

  it('keeps the live session visible to regular users after current meter prices are removed', async () => {
    auth.canManageBilling = false;
    vi.mocked(useListResourceMeters).mockReturnValue({
      data: [
        { id: 1, name: 'Renamed meter', creditsPerUnit: 0, session: { meterName: 'Heartbeats', creditsPerUnit: 30 } },
      ],
    } as never);
    vi.mocked(useGetResourceBillingConfiguration).mockReturnValue({
      data: {
        configuration: { creditsPerUsage: 0, creditsPerMinute: 0, creditsPerOperatingMinute: 0 },
        additionalItems: [],
      },
    } as never);
    render(<ResourceBillingInfo resourceId={205} />);
    expect(userView()).toBeInTheDocument();
  });

  it('preserves the cents in a large configured meter rate', async () => {
    vi.mocked(useListResourceMeters).mockReturnValue({
      data: [{ id: 1, name: 'Heartbeats', creditsPerUnit: Number.MAX_SAFE_INTEGER }],
    } as never);
    render(<ResourceBillingInfo resourceId={1} />);
    expect(await screen.findByText('90,071,992,547,409.91 credits')).toBeInTheDocument();
  });

  it('keeps captured skipped free meters visible to regular users', async () => {
    auth.canManageBilling = false;
    vi.mocked(useListResourceMeters).mockReturnValue({
      data: [
        {
          id: 1,
          name: 'Renamed meter',
          creditsPerUnit: 0,
          session: { sessionId: null, meterName: 'Heartbeats', creditsPerUnit: 0, latestValue: null },
        },
      ],
    } as never);
    vi.mocked(useGetResourceBillingConfiguration).mockReturnValue({
      data: {
        configuration: { creditsPerUsage: 0, creditsPerMinute: 0, creditsPerOperatingMinute: 0 },
        additionalItems: [],
      },
    } as never);
    render(<ResourceBillingInfo resourceId={205} />);
    expect(userView()).toBeInTheDocument();
  });

  it('displays the configured operating-minute rate', async () => {
    render(<ResourceBillingInfo resourceId={205} />);

    expect(await screen.findByText(en.perOperatingMinute.label)).toBeInTheDocument();
    // 300 minor units at minorUnit 2 => 3 credits per operating minute
    expect(screen.getByText('3 credits')).toBeInTheDocument();
  });

  it('displays a configured meter rate', async () => {
    render(<ResourceBillingInfo resourceId={205} />);

    expect(await screen.findByText('Heartbeats')).toBeInTheDocument();
    // 30 minor units at minorUnit 2 => 0.3 credits per kWh
    expect(screen.getByText('0.3 credits')).toBeInTheDocument();
  });

  it('includes the operating-minute rate in the default example cost', async () => {
    render(<ResourceBillingInfo resourceId={205} />);

    // 1 (per use) + 2 * 10 (session minutes) + 3 * 10 (operating minutes) = 51
    expect(await screen.findByText('51 credits')).toBeInTheDocument();
    expect(screen.getByText('Session duration (min)')).toBeInTheDocument();
    expect(screen.getByText('Attributed operating duration (min)')).toBeInTheDocument();
  });

  it('applies the billing factor to the example cost and the resulting balance', async () => {
    auth.billingFactor = 50;
    render(<ResourceBillingInfo resourceId={205} />);

    // 51 * 50 % = 25.5; the balance is 100
    expect(await screen.findByText(/^25\.5 credits/)).toBeInTheDocument();
    expect(screen.getByText('74.5 credits')).toBeInTheDocument();
    expect(screen.getByText('incl. your billing factor of 50%')).toBeInTheDocument();
  });

  it.each([
    ['100', 100],
    ['absent', undefined],
  ])('shows the plain example cost and no note for a billing factor that is %s', async (_name, factor) => {
    auth.billingFactor = factor;
    render(<ResourceBillingInfo resourceId={205} />);

    expect(await screen.findByText('51 credits')).toBeInTheDocument();
    expect(screen.queryByText(/billing factor/)).toBeNull();
  });

  it('has the note in German', () => {
    expect(de.example.billingFactorNote).toBe('inkl. Ihres Zahlungsfaktors von {{factor}} %');
  });

  it('shows only the price rows, with their editor, in the prices view', () => {
    render(<ResourceBillingInfo resourceId={205} view="prices" />);

    expect(screen.getByRole('button', { name: en.actions.edit })).toBeInTheDocument();
    expect(screen.getByText(en.perOperatingMinute.label)).toBeInTheDocument();
    expect(screen.queryByText(en.balance.label)).toBeNull();
    expect(screen.getByTestId('meter-notice')).toBeInTheDocument();
    expect(screen.getByTestId('settlement-notice')).toBeInTheDocument();
  });

  it('polls the balance every 5 s with a valid billing license', () => {
    render(<ResourceBillingInfo resourceId={1} />);
    expect(vi.mocked(useGetBillingBalance).mock.calls.at(-1)?.[2]).toMatchObject({
      enabled: true,
      refetchInterval: 5000,
    });
  });

  it.each([
    ['a license without billing', { data: { valid: true, modules: [] } }],
    ['an invalid license that lists billing', { data: { valid: false, modules: ['billing'] } }],
    [
      'a license that failed to load',
      { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' },
    ],
  ])('requests no balance and shows no billing for %s', (_name, license) => {
    vi.mocked(useGetLicenseInformation).mockReturnValue(license as never);
    render(<ResourceBillingInfo resourceId={1} />);
    expect(vi.mocked(useGetBillingBalance).mock.calls.at(-1)?.[2]).toMatchObject({ enabled: false });
    expect(vi.mocked(useGetBillingConfiguration).mock.calls.at(-1)?.[2]).toMatchObject({ enabled: false });
    expect(userView()).toBeNull();
    expect(screen.queryByTestId('live-session')).toBeNull();
  });

  it.each([
    ['a license without billing', { data: { valid: true, modules: [] } }],
    ['an invalid license that lists billing', { data: { valid: false, modules: ['billing'] } }],
    [
      'a license that failed to load',
      { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' },
    ],
  ])('renders no prices and no meter notices in the prices view for %s', (_name, license) => {
    vi.mocked(useGetLicenseInformation).mockReturnValue(license as never);
    render(<ResourceBillingInfo resourceId={1} view="prices" />);
    expect(screen.queryByText(en.perOperatingMinute.label)).toBeNull();
    expect(screen.queryByTestId('meter-notice')).toBeNull();
    expect(screen.queryByTestId('settlement-notice')).toBeNull();
  });
});
