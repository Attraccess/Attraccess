import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ControllerDiagnostics, WagoStatus } from './ControllerDiagnostics';
import { useWagoDiagnostics } from './diagnostics';
import type { WagoDiagnostics } from './diagnostics';

vi.mock('./diagnostics', () => ({ useWagoDiagnostics: vi.fn() }));
vi.mock('@heroui/react', () => {
  const part = ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  );
  return {
    Button: ({ children }: { children: React.ReactNode | ((props: object) => React.ReactNode) }) => (
      <button>{typeof children === 'function' ? children({}) : children}</button>
    ),
    Card: Object.assign(part, { Header: part, Title: part, Description: part, Content: part }),
    Alert: part,
    AlertContent: part,
    AlertDescription: part,
    AlertIndicator: part,
    AlertTitle: part,
  };
});

beforeEach(() => useTranslationState.getState().setLanguage('en'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function fixture(): WagoDiagnostics {
  return {
    controllerId: 1,
    generatedAt: new Date().toISOString(),
    name: 'Controller',
    connectivity: 'online',
    heartbeatAt: new Date().toISOString(),
    heartbeatFreshness: 'fresh',
    runtimeVersion: '1',
    protocolVersion: '1',
    capabilities: [],
    incompatible: false,
    sequenceGaps: 0,
    dropCounts: null,
    sequenceExplanation: 'Per category',
    activeStream: 'boot',
    trackingExhausted: false,
    stateConnected: true,
    stateHardwareAvailable: null,
    stateSourceAt: new Date().toISOString(),
    configuration: {
      draftUpdatedAt: null,
      draftChanged: false,
      validationErrorCount: 0,
      validationCodes: [],
      validationErrors: [],
      rejectionErrors: [],
      publishedRevision: 2,
      publishedState: 'applied',
      appliedRevision: 2,
      reportedRevision: 2,
      revisionMismatch: false,
      rejected: false,
    },
    hardwareReadiness: 'unknown',
    hardwareReadinessReason: 'No hardware evidence',
    channels: [],
    faults: [],
    references: [],
    referencesTruncated: false,
    events: [],
    limitations: [],
  };
}

describe('diagnostics isolation', () => {
  it('keeps its surrounding host usable after a diagnostics render failure', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(useWagoDiagnostics, { partial: true }).mockImplementation(() => {
      throw new Error('render failure');
    });
    render(
      <main>
        <button>Host configuration</button>
        <ControllerDiagnostics controllerId={1} />
      </main>,
    );
    expect(screen.getByText('Host configuration')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('could not be displayed');
    error.mockRestore();
  });
  it('reports polling failures without hiding host controls', () => {
    vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
      isError: true,
      isPending: false,
      dataUpdatedAt: Date.now(),
      data: fixture(),
      refetch: vi.fn(),
    });
    render(<ControllerDiagnostics controllerId={1} onConfigure={() => undefined} />);
    expect(screen.getByText('Open configuration')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Diagnostics unavailable');
    expect(screen.queryByText('Controller: online')).toBeNull();
  });

  it('lists every configuration problem, fault and missing piece of evidence of a struggling controller', () => {
    const data = fixture();
    data.heartbeatAt = null;
    data.heartbeatFreshness = 'stale';
    data.connectivity = 'offline';
    data.incompatible = true;
    data.capabilities = ['configuration-v1'];
    data.stateConnected = false;
    data.stateHardwareAvailable = false;
    data.stateSourceAt = null;
    data.sequenceGaps = null;
    data.activeStream = null;
    data.trackingExhausted = true;
    data.configuration = {
      ...data.configuration,
      draftUpdatedAt: '2026-09-30T10:00:00.000Z',
      draftChanged: true,
      publishedRevision: null,
      publishedState: null,
      appliedRevision: null,
      reportedRevision: null,
      revisionMismatch: true,
      rejected: true,
      validationErrorCount: 2,
      validationCodes: ['missing_name', 'duplicate_name'],
      validationErrors: [{ path: '$.logicalChannels[0].id', code: 'duplicate_name' }],
      rejectionErrors: [{ path: '$.logicalChannels[1]', code: 'unsupported_capability' }],
    };
    data.faults = [
      { channelId: 'output', code: 'write_failed', receivedAt: '2026-09-30T10:05:00.000Z' },
    ] as WagoDiagnostics['faults'];
    render(<WagoStatus diagnostics={data} />);
    const page = document.body.textContent ?? '';
    expect(page).toContain('Controller: offline');
    expect(page).toMatch(/Permanent heartbeat: Not seen yet/);
    expect(page).toContain('Draft: unpublished changes · Published: none (none) · Applied: none · Reported: unknown');
    expect(page).toContain(
      'Configuration needs attention: controller rejected publication. revisions do not match. 2 draft validation errors.',
    );
    expect(page).toContain('Runtime reports hardware unavailable.');
    expect(page).toContain('Draft errors: missing_name, duplicate_name');
    expect(page).toContain('Draft $.logicalChannels[0].id: duplicate_name.');
    expect(page).toContain('Rejected $.logicalChannels[1]: unsupported_capability.');
    expect(page).toContain('Observed source connection: disconnected · Source state time: unavailable');
    expect(page).toContain('Sequence gaps: unavailable · Boot: legacy/unavailable');
    expect(page).toContain('Stream tracking limit reached.');
    expect(page).toContain('incompatible; update the runtime');
    expect(page).toContain('Recent fault on output: write_failed');
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(5);
  });

  it('reports an unknown source connection when the runtime has not said anything yet', () => {
    const data = fixture();
    data.stateConnected = null;
    render(<WagoStatus diagnostics={data} />);
    expect(document.body.textContent).toContain('Observed source connection: unknown');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows canonical input separately and never promotes unknown hardware readiness', () => {
    const data = fixture();
    data.channels = [
      {
        id: 'door',
        profile: 'input',
        capabilities: ['input'],
        disconnectPolicy: { mode: 'hold' },
        safeState: 'not applicable',
        samples: [
          {
            kind: 'input',
            value: true,
            sourceAt: data.generatedAt,
            receivedAt: data.generatedAt,
            streamId: 'boot',
            sequence: 1,
            sourceFreshness: 'fresh',
            current: true,
            availabilityReason: 'current',
          },
        ],
        current: true,
        fault: null,
        acknowledgement: null,
      },
    ];
    vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
      isError: false,
      isPending: false,
      data,
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });
    render(<ControllerDiagnostics controllerId={1} />);
    expect(screen.getByText(/Latest input: true/)).toBeTruthy();
    expect(screen.getByText(/Hardware readiness: unknown/)).toBeTruthy();
    expect(screen.queryByText(/Latest output/)).toBeNull();
  });
  it.each([
    ['en', 'fresh', true, null, 'No current report from the controller'],
    ['de', 'fresh', true, null, 'Kein aktueller Bericht der Steuerung'],
    ['en', 'stale', true, { oversized: 3, overload: 1 }, 'No current report from the controller'],
    ['en', 'stale', false, { oversized: 3, overload: 1 }, 'Not reported by this runtime version'],
  ] as const)(
    'does not present missing or stale drop counters as current (%s, heartbeat %s, bounded %s)',
    (language, freshness, bounded, dropCounts, summary) => {
      useTranslationState.getState().setLanguage(language);
      vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
        isError: false,
        isPending: false,
        data: {
          ...fixture(),
          heartbeatFreshness: freshness,
          capabilities: bounded ? ['bounded-messages-v1'] : [],
          dropCounts,
        },
        dataUpdatedAt: Date.now(),
        refetch: vi.fn(),
      });
      render(<ControllerDiagnostics controllerId={1} />);
      expect(screen.getByText(summary).tagName).toBe('DD');
      expect(screen.queryByText(/times out like|Zeitüberschreitung/)).toBeNull();
    },
  );
  it.each([
    ['en', 1, '1 disabled channel is configured. The controller neither polls nor publishes it, so it has no samples.'],
    [
      'en',
      2,
      '2 disabled channels are configured. The controller neither polls nor publishes them, so they have no samples.',
    ],
    [
      'de',
      1,
      '1 deaktivierter Kanal ist konfiguriert. Der Controller fragt ihn weder ab noch veröffentlicht er ihn, daher hat er keine Werte.',
    ],
    [
      'de',
      2,
      '2 deaktivierte Kanäle sind konfiguriert. Der Controller fragt sie weder ab noch veröffentlicht er sie, daher haben sie keine Werte.',
    ],
  ] as const)('counts disabled channels with singular and plural wording (%s, %i)', (language, count, text) => {
    useTranslationState.getState().setLanguage(language);
    vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
      isError: false,
      isPending: false,
      data: {
        ...fixture(),
        disabledChannels: Array.from({ length: count }, (_, index) => ({
          id: `reading-${index}`,
          profile: 'generic-monitored-input',
          capabilities: ['input', 'measurement'],
          availability: 'disabled' as const,
        })),
      },
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });
    render(<ControllerDiagnostics controllerId={1} />);
    expect(screen.getByText(text)).toBeTruthy();
  });
  it.each([
    ['en', { oversized: 3, overload: 1 }, 'Dropped messages', '3 too large · 1 while overloaded', /times out like/],
    [
      'de',
      { oversized: 3, overload: 1 },
      'Verworfene Nachrichten',
      '3 zu groß · 1 bei Überlastung',
      /Zeitüberschreitung/,
    ],
    ['en', null, 'Dropped messages', 'Not reported by this runtime version', null],
    ['de', null, 'Verworfene Nachrichten', 'Diese Version der Laufzeitumgebung meldet sie nicht', null],
  ] as const)('shows the drop counters in %s: %j', (language, dropCounts, label, value, explanation) => {
    useTranslationState.getState().setLanguage(language);
    vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
      isError: false,
      isPending: false,
      data: { ...fixture(), dropCounts },
      dataUpdatedAt: Date.now(),
      refetch: vi.fn(),
    });
    render(<ControllerDiagnostics controllerId={1} />);
    expect(screen.getByText(label).nextElementSibling?.textContent).toBe(value);
    if (explanation) expect(screen.getByText(explanation)).toBeTruthy();
    else expect(screen.queryByText(/times out like|Zeitüberschreitung/)).toBeNull();
  });
  it('hides cached online status when successful polling stalls, without another query update', () => {
    vi.useFakeTimers();
    try {
      const data = fixture();
      vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
        isError: false,
        isPending: false,
        data,
        dataUpdatedAt: Date.now(),
        refetch: vi.fn(),
      });
      render(<ControllerDiagnostics controllerId={1} />);
      expect(screen.getByText('Controller: online')).toBeTruthy();
      act(() => vi.advanceTimersByTime(16_000));
      expect(screen.queryByText('Controller: online')).toBeNull();
      expect(screen.getByRole('alert').textContent).toContain('refresh is overdue');
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([
    ['en', 'Resource 7, flow "Main flow", node n1', 'Global flow "Power off all", node n2'],
    ['de', 'Ressource 7, Ablauf „Main flow“, Knoten n1', 'Globaler Ablauf „Power off all“, Knoten n2'],
  ] as const)(
    'links resource-flow and global-flow references to their own editor (%s)',
    (language, resourceLabel, flowLabel) => {
      useTranslationState.getState().setLanguage(language);
      const base = {
        channelId: 'out',
        control: true,
        invalid: false,
        conflict: false,
        conflictResourceIds: [],
        conflictResourceFlows: [],
        conflictFlowIds: [],
      };
      vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
        isError: false,
        isPending: false,
        data: {
          ...fixture(),
          references: [
            {
              ...base,
              nodeId: 'n1',
              resourceId: 7,
              flowId: 4,
              flowName: 'Main flow',
              href: '/resources/7/flows/4?node=n1',
            },
            {
              ...base,
              nodeId: 'n2',
              resourceId: null,
              flowId: 3,
              flowName: 'Power off all',
              href: '/devices/flows/3?node=n2',
              conflict: true,
            },
            {
              ...base,
              nodeId: 'n2',
              resourceId: 8,
              flowId: null,
              href: '/resources/8/flows',
              control: false,
              invalid: true,
            },
          ],
        },
        dataUpdatedAt: Date.now(),
        refetch: vi.fn(),
      });
      render(<ControllerDiagnostics controllerId={1} />);

      expect(screen.getByText(resourceLabel).getAttribute('href')).toBe('/resources/7/flows/4?node=n1');
      expect(screen.getByText(flowLabel).getAttribute('href')).toBe('/devices/flows/3?node=n2');
      // A global node and a resource node may share a node id without sharing a list key.
      expect(screen.getAllByRole('link')).toHaveLength(3);
    },
  );
  it('accepts polling failure from an embedding host and suppresses the cached status', () => {
    render(<WagoStatus diagnostics={fixture()} pollingFailed />);
    expect(screen.queryByText('Controller: online')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('status is unknown');
  });
  it('uses local receipt time rather than the server-generated timestamp for polling freshness', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-09-05T12:00:00Z'));
    try {
      const data = fixture();
      data.generatedAt = '2026-09-05T12:01:00Z';
      vi.mocked(useWagoDiagnostics, { partial: true }).mockReturnValue({
        isError: false,
        isPending: false,
        data,
        dataUpdatedAt: Date.now(),
        refetch: vi.fn(),
      });
      render(<ControllerDiagnostics controllerId={1} />);
      expect(screen.getByText('Controller: online')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
