// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapabilityState, CapabilityValueState, MatchedProfileView } from './devices/api';
import { detail, endpoint, stateEntry, status } from './test-utils/fixtures';
import { renderMatter, signIn, ALL_KEYS } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
  removeSettings: vi.fn(),
  reconnect: vi.fn(),
}));
const devices = vi.hoisted(() => ({
  listNodes: vi.fn(),
  getNode: vi.fn(),
  getEndpointState: vi.fn(),
  getNodeHistory: vi.fn(),
  getReconciliation: vi.fn(),
}));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric-backup/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));
vi.mock('./fabric-backup/FabricBackupSection', () => ({ FabricBackupSection: () => null }));

configure({ testIdAttribute: 'data-cy' });

const OBSERVED = '2026-12-04T10:00:00.000Z';

const value = (key: string, overrides: Partial<CapabilityValueState> = {}): CapabilityValueState => ({
  key,
  labelKey: `profiles.temperature.values.${key}`,
  value: null,
  unit: null,
  unknownReason: null,
  quality: 'good',
  freshness: 'fresh',
  observedAt: OBSERVED,
  constraints: null,
  fault: null,
  uncertainActuation: false,
  changedWhileUnobserved: false,
  raw: null,
  ...overrides,
});

const profile = (key: MatchedProfileView['key'], overrides: Partial<CapabilityState> = {}): CapabilityState => ({
  key,
  group: 'sensor',
  labelKey: `profiles.${key}.label`,
  variant: null,
  variantLabelKey: null,
  support: 'supported',
  tested: 'not_tested',
  missing: [],
  safetyClass: 'non_safety',
  commands: [],
  primaryValue: key,
  values: [],
  ...overrides,
});

const onOff = profile('onOff', {
  group: 'actuator',
  variant: 'plug',
  variantLabelKey: 'profiles.onOff.variants.plug',
  primaryValue: 'on',
  commands: [
    {
      id: 'on',
      name: 'On',
      labelKey: 'profiles.onOff.commands.on',
      clusterId: 6,
      commandId: 1,
      available: true,
      reason: null,
    },
  ],
  values: [
    value('on', {
      labelKey: 'profiles.onOff.values.on',
      value: true,
      raw: { clusterId: 6, attributeId: 0, stateKey: 'onOff.onOff', value: true, source: 'subscription_report' },
    }),
  ],
});

const temperature = profile('temperature', {
  values: [
    value('temperature', {
      value: 21.4,
      unit: 'Cel',
      freshness: 'stale',
      raw: {
        clusterId: 0x0402,
        attributeId: 0,
        stateKey: 'temperatureMeasurement.measuredValue',
        value: 2_140,
        source: 'subscription_report',
      },
    }),
  ],
});

const battery = profile('battery', {
  group: 'battery',
  support: 'partial',
  missing: ['attribute:powerSource.batPercentRemaining'],
  primaryValue: 'percent',
  values: [
    value('percent', { labelKey: 'profiles.battery.values.percent', unit: '%', unknownReason: 'unsupported_feature' }),
    value('chargeLevel', { labelKey: 'profiles.battery.values.chargeLevel', value: 'warning' }),
  ],
});

const dimmable = profile('dimmable', {
  group: 'actuator',
  primaryValue: 'level',
  values: [value('level', { labelKey: 'profiles.dimmable.values.level', value: 128 })],
});

const energy = profile('electricalEnergy', {
  group: 'energy',
  primaryValue: 'importedCumulative',
  values: [
    value('importedCumulative', {
      labelKey: 'profiles.electricalEnergy.values.importedCumulative',
      value: 0.002,
      unit: 'kWh',
      kind: 'cumulative',
      counterEvent: { kind: 'reset', previousValue: 12.5, at: OBSERVED },
    }),
    value('importedPeriodic', {
      labelKey: 'profiles.electricalEnergy.values.importedPeriodic',
      value: 0.15,
      unit: 'kWh',
      kind: 'periodic',
      period: { startTimestamp: 1_764_892_800, endTimestamp: 1_764_896_400, startSystime: null, endSystime: null },
    }),
  ],
});

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue([]);
  devices.getNode.mockResolvedValue(
    detail('node-1', {
      endpoints: [
        endpoint(1, {
          profile: 'onOff',
          profiles: [onOff, temperature, battery, energy],
          clusters: [
            {
              clusterId: 0x0006,
              role: 'server',
              revision: 1,
              featureMap: 0,
              attributeIds: [0],
              acceptedCommandIds: [],
            },
            {
              clusterId: 0x0003,
              role: 'server',
              revision: 1,
              featureMap: 0,
              attributeIds: [0],
              acceptedCommandIds: [],
            },
          ],
        }),
      ],
    }),
  );
  devices.getEndpointState.mockResolvedValue({
    endpointRef: 'endpoint-1',
    states: [
      stateEntry(),
      stateEntry({
        stateKey: 'temperatureMeasurement.measuredValue',
        reported: { value: 2_140, observedAt: OBSERVED, receivedAt: OBSERVED },
      }),
      stateEntry({
        stateKey: 'doorLock.lockState',
        reported: { value: 1, observedAt: OBSERVED, receivedAt: OBSERVED },
      }),
    ],
    capabilities: [onOff, dimmable, temperature, battery, energy],
  });
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
  devices.getReconciliation.mockResolvedValue({
    lastStartedAt: null,
    lastFinishedAt: null,
    lastResult: null,
    lastSummary: null,
    sidecarFabricId: null,
    events: {},
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const capability = async (key: string) => {
  const list = await screen.findByTestId('matter-capabilities');
  return within(list)
    .getAllByTestId('matter-capability')
    .find((item) => item.dataset.profile === key) as HTMLElement;
};

describe('device capabilities', () => {
  it('lists each matched profile with its label, variant, support and tested chips and formatted values', async () => {
    renderMatter('/matter/devices/node-1');
    const plug = await capability('onOff');
    expect(within(plug).getByTestId('matter-capability-label')).toHaveTextContent('Switch (On/Off) · Plug');
    expect(within(plug).getByTestId('matter-capability-support')).toHaveTextContent('Supported');
    expect(within(plug).getByTestId('matter-capability-tested')).toHaveTextContent('Not tested by Attraccess');
    expect(within(plug).getByTestId('matter-capability-value-text')).toHaveTextContent('On');
    const climate = await capability('temperature');
    expect(within(climate).getByTestId('matter-capability-value-text')).toHaveTextContent('21.4 °C');
  });

  it('tells that an actuator is a convenience switch, not a safety function, and offers no command buttons', async () => {
    renderMatter('/matter/devices/node-1');
    const plug = await capability('onOff');
    expect(within(plug).getByTestId('matter-capability-not-safety')).toHaveTextContent(
      'not a machine-safety authorization',
    );
    expect(within(plug).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(await capability('temperature')).queryByTestId('matter-capability-not-safety'),
    ).not.toBeInTheDocument();
  });

  it('marks stale, unknown and partially supported values and counter resets', async () => {
    renderMatter('/matter/devices/node-1');
    expect(within(await capability('temperature')).getByTestId('matter-capability-stale')).toBeInTheDocument();
    const power = await capability('battery');
    expect(within(power).getByTestId('matter-capability-support')).toHaveTextContent('Partially supported');
    const [percent, level] = within(power).getAllByTestId('matter-capability-value-text');
    expect(percent).toHaveTextContent('Not provided by the device');
    expect(level).toHaveTextContent('Low');
    expect(
      within(await capability('electricalEnergy')).getByTestId('matter-capability-counter-event'),
    ).toHaveTextContent('Counter reset (was 12.5 kWh)');
  });

  it('shows a dimmer level as a percentage of the Matter range', async () => {
    renderMatter('/matter/devices/node-1');
    expect(within(await capability('dimmable')).getByTestId('matter-capability-value-text')).toHaveTextContent(
      '50 % (128 of 254)',
    );
  });

  it('shows the period a periodic energy value covers', async () => {
    renderMatter('/matter/devices/node-1');
    const period = within(await capability('electricalEnergy')).getByTestId('matter-capability-period');
    expect(period).toHaveTextContent(/^per period, .*2025.* – .*2025/);
  });

  it('shows only the state entries no capability covers, and no raw IDs', async () => {
    renderMatter('/matter/devices/node-1');
    const entries = await screen.findByTestId('matter-state-entries');
    await capability('onOff');
    // The lock's state has no standard profile here; the plug and temperature entries are shown as capabilities.
    expect(entries.textContent).toMatch(/LockLocked/);
    expect(within(entries).getAllByTestId('matter-capability-value')).toHaveLength(7);
    expect(entries.textContent).not.toMatch(/0x0402|clusterId|measuredValue/);
  });

  it('falls back to the state entries when the API sends no capabilities', async () => {
    devices.getEndpointState.mockResolvedValue({ endpointRef: 'endpoint-1', states: [stateEntry()] });
    renderMatter('/matter/devices/node-1');
    const entries = await screen.findByTestId('matter-state-entries');
    expect(within(entries).queryByTestId('matter-capabilities')).not.toBeInTheDocument();
    expect(entries.textContent).not.toBe('');
  });

  it('keeps unsupported clusters, profile support and value provenance in Diagnostics only', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/devices/node-1');
    await capability('onOff');
    expect(screen.getByTestId('matter-endpoint-tree').textContent).not.toMatch(/0x0003|stateKey|subscription_report/);
    await user.click(screen.getByTestId('matter-diagnostics-toggle'));
    const json = await screen.findByTestId('matter-diagnostics-json');
    expect(json).toHaveTextContent('"unsupportedClusters": [ "0x0003" ]');
    expect(json).toHaveTextContent('"missing": [ "attribute:powerSource.batPercentRemaining" ]');
    const provenance = await screen.findByTestId('matter-diagnostics-provenance');
    expect(provenance).toHaveTextContent('Endpoint 1: capability values and their source');
    expect(provenance).toHaveTextContent('"stateKey": "temperatureMeasurement.measuredValue"');
    expect(provenance).toHaveTextContent('"clusterId": "0x0402"');
  });
});
