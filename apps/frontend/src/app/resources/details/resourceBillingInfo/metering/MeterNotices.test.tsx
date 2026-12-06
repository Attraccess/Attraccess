import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useGetResourceMeteringStatus,
  useRetryResourceMeteringSettlement,
  useWaiveResourceMeteringSettlement,
} from '@attraccess/react-query-client';
import { EnergySettlementNotices, MeterSetupNotice } from './MeterNotices';
import en from './en.json';

const auth = vi.hoisted(() => ({ permissions: new Set<string>() }));

vi.mock('@attraccess/react-query-client', () => ({
  useGetResourceMeteringStatus: vi.fn(),
  UseGetResourceMeteringStatusKeyFn: () => ['status'],
  useRetryResourceMeteringSettlement: vi.fn(),
  useWaiveResourceMeteringSettlement: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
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
    return {
      useTranslations: () => ({
        t: (key: string, params?: Record<string, string | number>) =>
          Object.entries(params ?? {}).reduce(
            (out, [name, value]) => out.replaceAll(`{{${name}}}`, String(value)),
            resolve(key) ?? key,
          ),
        tExists: (key: string) => resolve(key) !== undefined,
      }),
    };
  })()),
  ...(await (() => ({
    Button: ({ children, onPress }: { children: ReactNode; onPress?: () => void }) => (
      <button onClick={onPress}>{children}</button>
    ),
  }))()),
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => auth.permissions.has(permission) }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), apiError: vi.fn() }),
}));

const retry = vi.fn();
const waive = vi.fn();

function mockStatus(status: object) {
  vi.mocked(useGetResourceMeteringStatus).mockReturnValue({
    data: { meters: [], ...status },
  } as ReturnType<typeof useGetResourceMeteringStatus>);
}

describe('meter notices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.permissions = new Set(['billing.manage', 'resources.update']);
    vi.mocked(useRetryResourceMeteringSettlement).mockReturnValue({
      mutate: retry,
      isPending: false,
    } as never);
    vi.mocked(useWaiveResourceMeteringSettlement).mockReturnValue({
      mutate: waive,
      isPending: false,
    } as never);
  });

  it('tells what is missing from the meter and links to the flows when energy billing is on', () => {
    mockStatus({
      meters: [
        {
          meterId: 1,
          name: 'Heartbeats',
          creditsPerUnit: 30,
          configured: false,
          problems: ['ready-unreachable', 'collect-trigger-missing'],
        },
      ],
      unsettled: [],
    });
    render(<MeterSetupNotice resourceId={7} />);
    expect(screen.getByText('Heartbeats: ' + en.setup.problems['ready-unreachable'])).toBeInTheDocument();
    expect(screen.getByText('Heartbeats: ' + en.setup.problems['collect-trigger-missing'])).toBeInTheDocument();
    expect(screen.getByRole('link', { name: en.setup.action })).toHaveAttribute('href', '/resources/7/flows');
  });

  it('says that nodes of a meter are in a switched-off flow, even when the meter counts as set up', () => {
    mockStatus({
      meters: [
        {
          meterId: 1,
          name: 'Heartbeats',
          creditsPerUnit: 30,
          allocation: 'per-session',
          configured: true,
          problems: ['in-disabled-flow'],
        },
      ],
      unsettled: [],
    });
    render(<MeterSetupNotice resourceId={7} />);
    expect(screen.getByText(en.setup.disabledTitle)).toBeInTheDocument();
    expect(screen.getByText('Heartbeats: ' + en.setup.problems['in-disabled-flow'])).toBeInTheDocument();
  });

  it('warns that a shared meter without an on-demand reading cannot be split between sessions', () => {
    mockStatus({
      meters: [
        {
          meterId: 1,
          name: 'Heartbeats',
          creditsPerUnit: 30,
          allocation: 'shared',
          configured: true,
          problems: ['shared-needs-collect'],
        },
        {
          meterId: 2,
          name: 'Per session',
          creditsPerUnit: 30,
          allocation: 'per-session',
          configured: true,
          problems: ['shared-needs-collect'],
        },
      ],
      unsettled: [],
    });
    render(<MeterSetupNotice resourceId={7} />);
    expect(screen.getByText('Heartbeats: ' + en.setup.problems['shared-needs-collect'])).toBeInTheDocument();
    expect(screen.queryByText(/Per session/)).not.toBeInTheDocument();
    // Sessions can still start, so the notice must not claim that none can.
    expect(screen.getByText(en.setup.sharingTitle)).toBeInTheDocument();
    expect(screen.queryByText(en.setup.title)).not.toBeInTheDocument();
  });

  it('stays silent for a complete meter or when energy billing is off', () => {
    mockStatus({ configured: true, problems: [], unsettled: [] });
    const { container } = render(<MeterSetupNotice resourceId={7} />);
    expect(container).toBeEmptyDOMElement();
    mockStatus({
      meters: [
        { meterId: 1, name: 'Heartbeats', creditsPerUnit: 0, configured: false, problems: ['start-trigger-missing'] },
      ],
      unsettled: [],
    });
    const off = render(<MeterSetupNotice resourceId={7} />);
    expect(off.container).toBeEmptyDOMElement();
  });

  it('offers retry and waive for a pending energy charge and only waive for a failed one', () => {
    mockStatus({
      configured: true,
      problems: [],
      unsettled: [
        {
          sessionId: 'a',
          usageId: 11,
          status: 'pending',
          reason: 'meter unreachable',
          latestValue: '1.2',
          retryable: true,
        },
        { sessionId: 'b', usageId: 12, status: 'failed', reason: 'later session', latestValue: null, retryable: false },
      ],
    });
    render(<EnergySettlementNotices resourceId={7} />);

    expect(screen.getByText(en.unsettled.pending.description.replace('{{usageId}}', '11'))).toBeInTheDocument();
    expect(screen.getByText('Reason: meter unreachable')).toBeInTheDocument();
    expect(screen.getByText('Last accepted reading: 1.2 (not billed)')).toBeInTheDocument();
    expect(screen.getAllByText(en.unsettled.retry)).toHaveLength(1);
    expect(screen.getAllByText(en.unsettled.waive)).toHaveLength(2);

    fireEvent.click(screen.getByText(en.unsettled.retry));
    expect(retry).toHaveBeenCalledWith({ path: { resourceId: 7, sessionId: 'a' } });
    fireEvent.click(screen.getAllByText(en.unsettled.waive)[1]);
    expect(waive).toHaveBeenCalledWith({ path: { resourceId: 7, sessionId: 'b' } });
  });

  it('renders nothing when every energy charge is settled', () => {
    mockStatus({ configured: true, problems: [], unsettled: [] });
    const { container } = render(<EnergySettlementNotices resourceId={7} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('hides cached setup and settlement actions after billing permission is revoked', () => {
    mockStatus({
      meters: [
        { meterId: 1, name: 'Heartbeats', creditsPerUnit: 30, configured: false, problems: ['start-trigger-missing'] },
      ],
      unsettled: [{ sessionId: 'a', usageId: 11, status: 'pending', latestValue: null, retryable: true }],
    });
    const notices = (
      <>
        <MeterSetupNotice resourceId={7} />
        <EnergySettlementNotices resourceId={7} />
      </>
    );
    const { container, rerender } = render(notices);
    expect(screen.getByRole('button', { name: en.unsettled.retry })).toBeInTheDocument();

    auth.permissions.delete('billing.manage');
    rerender(
      <>
        <MeterSetupNotice resourceId={7} />
        <EnergySettlementNotices resourceId={7} />
      </>,
    );

    expect(container).toBeEmptyDOMElement();
    expect(useGetResourceMeteringStatus).toHaveBeenLastCalledWith(
      { path: { resourceId: 7 } },
      undefined,
      expect.objectContaining({ enabled: false }),
    );
  });

  it('shows billing setup information without a flow-editing link to a billing-only manager', () => {
    auth.permissions.delete('resources.update');
    mockStatus({
      meters: [
        { meterId: 1, name: 'Heartbeats', creditsPerUnit: 30, configured: false, problems: ['start-trigger-missing'] },
      ],
      unsettled: [],
    });
    render(<MeterSetupNotice resourceId={7} />);
    expect(screen.getByText(en.setup.title)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: en.setup.action })).not.toBeInTheDocument();
  });
});
