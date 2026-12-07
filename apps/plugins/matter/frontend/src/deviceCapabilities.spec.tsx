// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { act, cleanup, configure, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CapabilityState, CapabilityValueState, MatchedProfileView } from './devices/api';
import { detail, endpoint, nodeList, stateEntry, status } from './test-utils/fixtures';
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
}));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));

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
  alarm: false,
  attention: false,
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
  warning: null,
  commands: [],
  primaryValue: key,
  values: [],
  ...overrides,
});

const onOff = profile('onOff', {
  group: 'actuator',
  warning: 'nonSafety',
  variant: 'plug',
  variantLabelKey: 'profiles.onOff.variants.plug',
  tested: 'tested_by_attraccess',
  primaryValue: 'on',
  commands: [
    {
      id: 'on',
      name: 'On',
      labelKey: 'profiles.onOff.commands.on',
      clusterId: 6,
      commandId: 1,
      kind: 'invoke',
      available: true,
      reason: null,
      arguments: [],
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

const humidity = profile('humidity', {
  support: 'unsupported',
  missing: ['attribute:relativeHumidityMeasurement.measuredValue'],
  values: [
    value('humidity', {
      labelKey: 'profiles.humidity.values.humidity',
      unit: '%',
      unknownReason: 'malformed',
      quality: 'fault',
      freshness: 'unknown',
      observedAt: null,
      fault: { code: 'measurement_fault', message: 'Sensor disconnected', at: OBSERVED },
    }),
  ],
});

const contact = profile('contact', {
  values: [value('closed', { labelKey: 'profiles.contact.values.closed', unknownReason: 'null_from_device' })],
});

const occupancy = profile('occupancy', {
  values: [value('occupied', { labelKey: 'profiles.occupancy.values.occupied', unknownReason: 'out_of_range' })],
});

const battery = profile('battery', {
  group: 'battery',
  support: 'partial',
  missing: ['attribute:powerSource.batPercentRemaining'],
  primaryValue: 'percent',
  values: [
    value('percent', {
      labelKey: 'profiles.battery.values.percent',
      unit: '%',
      unknownReason: 'unsupported_feature',
      freshness: 'unknown',
      observedAt: null,
    }),
    value('chargeLevel', { labelKey: 'profiles.battery.values.chargeLevel', value: 'warning', attention: true }),
    value('replacementNeeded', {
      labelKey: 'profiles.battery.values.replacementNeeded',
      value: true,
      attention: true,
    }),
    value('lastReplaced', { labelKey: 'profiles.battery.values.lastReplaced', value: '2026-11-30T08:15:00.000Z' }),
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
    value('exportedCumulative', {
      labelKey: 'profiles.electricalEnergy.values.exportedCumulative',
      value: 1.5,
      unit: 'kWh',
      kind: 'cumulative',
      counterEvent: { kind: 'wrap', previousValue: 9_000, at: OBSERVED },
    }),
    value('importedPeriodic', {
      labelKey: 'profiles.electricalEnergy.values.importedPeriodic',
      value: 0.15,
      unit: 'kWh',
      kind: 'periodic',
      period: { startTimestamp: 1_764_892_800, endTimestamp: 1_764_896_400, startSystime: null, endSystime: null },
    }),
    value('exportedPeriodic', {
      labelKey: 'profiles.electricalEnergy.values.exportedPeriodic',
      value: 0.05,
      unit: 'kWh',
      kind: 'periodic',
      // System time counts from the device's boot: 15 minutes, never a date in 1970.
      period: { startTimestamp: null, endTimestamp: null, startSystime: 1_000_000, endSystime: 1_900_000 },
    }),
  ],
});

const reachability = profile('reachability', {
  group: 'reachability',
  primaryValue: 'reachable',
  values: [value('reachable', { labelKey: 'profiles.reachability.values.reachable', value: false })],
});

const health = profile('health', {
  group: 'health',
  primaryValue: 'state',
  values: [
    value('state', { labelKey: 'profiles.health.values.state', value: 'faulted' }),
    value('valueQuality', { labelKey: 'profiles.health.values.valueQuality', value: 'good' }),
  ],
});

const CAPABILITIES = [
  onOff,
  dimmable,
  contact,
  occupancy,
  temperature,
  humidity,
  battery,
  energy,
  reachability,
  health,
];

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getNode.mockResolvedValue(
    detail('1', {
      endpoints: [
        endpoint(1, {
          profile: 'onOff',
          profiles: CAPABILITIES,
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
    nodeId: '1',
    endpointId: 1,
    states: [
      stateEntry(),
      stateEntry({
        stateKey: 'temperatureMeasurement.measuredValue',
        reported: { value: 2_140, observedAt: OBSERVED, quality: 'good', source: null },
      }),
      stateEntry({
        stateKey: 'doorLock.lockState',
        reported: { value: 1, observedAt: OBSERVED, quality: 'good', source: null },
      }),
    ],
    capabilities: CAPABILITIES,
  });
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  act(() => useTranslationState.setState({ language: 'en' }));
});

const valueRow = (item: HTMLElement, key: string) =>
  within(item)
    .getAllByTestId('matter-capability-value')
    .find((row) => row.dataset.valueKey === key) as HTMLElement;

const capability = async (key: string) => {
  const list = await screen.findByTestId('matter-capabilities');
  return within(list)
    .getAllByTestId('matter-capability')
    .find((item) => item.dataset.profile === key) as HTMLElement;
};

describe('device capabilities', () => {
  it('lists each matched profile with its label, variant, support and tested chips and formatted values', async () => {
    renderMatter('/matter/devices/1');
    const plug = await capability('onOff');
    expect(within(plug).getByTestId('matter-capability-label')).toHaveTextContent('Switch (On/Off) · Plug');
    expect(within(plug).getByTestId('matter-capability-support')).toHaveTextContent('Supported');
    expect(within(plug).getByTestId('matter-capability-tested')).toHaveTextContent('Tested by Attraccess');
    expect(within(plug).getByTestId('matter-capability-value-text')).toHaveTextContent('On');
    expect(within(plug).getByTestId('matter-capability-observed')).toHaveTextContent(/^Observed: .*2026/);
    const climate = await capability('temperature');
    expect(within(climate).getByTestId('matter-capability-tested')).toHaveTextContent('Not tested by Attraccess');
    expect(within(climate).getByTestId('matter-capability-value-text')).toHaveTextContent('21.4 °C');
    expect(within(await capability('humidity')).getByTestId('matter-capability-support')).toHaveTextContent(
      'Not supported',
    );
  });

  it('formats numbers and units in German', async () => {
    act(() => useTranslationState.setState({ language: 'de' }));
    renderMatter('/matter/devices/1');
    expect(within(await capability('temperature')).getByTestId('matter-capability-value-text')).toHaveTextContent(
      '21,4 °C',
    );
    expect(within(await capability('dimmable')).getByTestId('matter-capability-value-text')).toHaveTextContent(
      '50 % (128 von 254)',
    );
    const power = await capability('battery');
    expect(within(valueRow(power, 'replacementNeeded')).getByTestId('matter-capability-value-text')).toHaveTextContent(
      'Nötig',
    );
  });

  it('tells that an actuator is a convenience switch, not a safety function', async () => {
    // Without `matter.devices.command-direct` there are no command buttons (see deviceCommands.spec).
    signIn(...ALL_KEYS.filter((key) => key !== 'matter.devices.command-direct'));
    renderMatter('/matter/devices/1');
    const plug = await capability('onOff');
    expect(within(plug).getByTestId('matter-capability-not-safety')).toHaveTextContent('must never be what keeps');
    expect(within(plug).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(await capability('temperature')).queryByTestId('matter-capability-not-safety'),
    ).not.toBeInTheDocument();
  });

  it('marks stale values and says why a value is unknown, without a second "no data" chip', async () => {
    renderMatter('/matter/devices/1');
    expect(within(await capability('temperature')).getByTestId('matter-capability-stale')).toHaveTextContent('Stale');
    const reason = async (key: string) =>
      within(await capability(key)).getByTestId('matter-capability-value-text').textContent;
    expect(await reason('contact')).toBe('Unknown (the device sent no value)');
    expect(await reason('occupancy')).toBe('Out of range');
    expect(await reason('humidity')).toBe('Unreadable value');
    const power = await capability('battery');
    expect(within(power).getByTestId('matter-capability-support')).toHaveTextContent('Partially supported');
    const percent = valueRow(power, 'percent');
    expect(within(percent).getByTestId('matter-capability-value-text')).toHaveTextContent('Not provided by the device');
    expect(within(percent).queryByTestId('matter-capability-unknown')).not.toBeInTheDocument();
    expect(within(percent).queryByTestId('matter-capability-observed')).not.toBeInTheDocument();
  });

  it('shows the fault of a value', async () => {
    renderMatter('/matter/devices/1');
    expect(within(await capability('humidity')).getByTestId('matter-capability-fault')).toHaveTextContent(
      'Fault: Sensor disconnected',
    );
  });

  it('labels battery values plainly and marks the ones that need attention', async () => {
    renderMatter('/matter/devices/1');
    const power = await capability('battery');
    const rows = within(power).getAllByTestId('matter-capability-value');
    expect(rows.map((row) => row.firstElementChild?.textContent)).toEqual([
      'Battery level',
      'Battery status',
      'Battery replacement',
      'Last replaced',
    ]);
    expect(within(valueRow(power, 'chargeLevel')).getByTestId('matter-capability-attention')).toHaveTextContent('Low');
    expect(within(valueRow(power, 'replacementNeeded')).getByTestId('matter-capability-attention')).toHaveTextContent(
      'Needed',
    );
  });

  it('makes alarms stand out and names enum values the way their profile does', async () => {
    const smoke = profile('smokeCoAlarm', {
      group: 'sensor',
      primaryValue: 'smokeState',
      values: [
        value('smokeState', { labelKey: 'profiles.smokeCoAlarm.values.smokeState', value: 'critical', alarm: true }),
        value('coState', { labelKey: 'profiles.smokeCoAlarm.values.coState', value: 'normal' }),
      ],
    });
    devices.getEndpointState.mockResolvedValue({
      nodeId: '1',
      endpointId: 1,
      states: [],
      capabilities: [...CAPABILITIES, smoke],
    });
    renderMatter('/matter/devices/1');
    const alarm = await capability('smokeCoAlarm');
    expect(within(valueRow(alarm, 'smokeState')).getByTestId('matter-capability-alarm')).toHaveTextContent('Alarm');
    expect(within(valueRow(alarm, 'coState')).queryByTestId('matter-capability-alarm')).not.toBeInTheDocument();
  });

  it('shows health and reachability with the chips of the node health', async () => {
    renderMatter('/matter/devices/1');
    const state = valueRow(await capability('health'), 'state');
    expect(within(state).getByTestId('matter-health-faulted')).toHaveTextContent('Faulted');
    expect(valueRow(await capability('health'), 'valueQuality')).toHaveTextContent('Good');
    expect(within(await capability('reachability')).getByTestId('matter-reachability-unreachable')).toHaveTextContent(
      'Unreachable',
    );
  });

  it('shows counter resets and wraps with the previous value', async () => {
    renderMatter('/matter/devices/1');
    const meter = await capability('electricalEnergy');
    expect(
      within(valueRow(meter, 'importedCumulative')).getByTestId('matter-capability-counter-event'),
    ).toHaveTextContent('Counter reset (was 12.5 kWh)');
    expect(
      within(valueRow(meter, 'exportedCumulative')).getByTestId('matter-capability-counter-event'),
    ).toHaveTextContent('Counter wrapped (was 9,000 kWh)');
  });

  it('shows a dimmer level as a percentage of the Matter range', async () => {
    renderMatter('/matter/devices/1');
    expect(within(await capability('dimmable')).getByTestId('matter-capability-value-text')).toHaveTextContent(
      '50% (128 of 254)',
    );
  });

  it('shows a date value as a date, not as the raw timestamp', async () => {
    renderMatter('/matter/devices/1');
    const power = await capability('battery');
    const replaced = within(valueRow(power, 'lastReplaced')).getByTestId('matter-capability-value-text');
    expect(replaced).toHaveTextContent(/2026/);
    expect(replaced.textContent).not.toContain('T08:15');
  });

  it('shows the dates of a periodic energy value, or only its length when the device sent system times', async () => {
    renderMatter('/matter/devices/1');
    const meter = await capability('electricalEnergy');
    expect(within(valueRow(meter, 'importedPeriodic')).getByTestId('matter-capability-period')).toHaveTextContent(
      /^Period: .*2025.* – .*2025/,
    );
    const length = within(valueRow(meter, 'exportedPeriodic')).getByTestId('matter-capability-period');
    expect(length).toHaveTextContent(/^Period length: 15/);
    expect(length.textContent).not.toMatch(/1970/);
  });

  it('shows only the state entries no capability covers', async () => {
    renderMatter('/matter/devices/1');
    const entries = await screen.findByTestId('matter-state-entries');
    await capability('onOff');
    // The lock's state has no standard profile here; the plug and temperature entries are shown as capabilities.
    const others = within(entries).getAllByTestId('matter-state-entry');
    expect(others).toHaveLength(1);
    expect(others[0]).toHaveTextContent(/LockLocked/);
    expect(
      within(entries)
        .getAllByTestId('matter-capability')
        .map((item) => item.dataset.profile),
    ).toEqual(CAPABILITIES.map((item) => item.key));
  });

  it('shows no raw IDs outside Diagnostics, and Diagnostics loads no state of its own', async () => {
    const user = userEvent.setup();
    const { live } = renderMatter('/matter/devices/1');
    await capability('onOff');
    const page = screen.getByTestId('matter-device-detail');
    expect(page.textContent).not.toMatch(/0x[0-9a-f]{4}/i);
    expect(page.textContent).not.toMatch(/clusterId|stateKey|measuredValue|subscription_report/);
    await user.click(screen.getByTestId('matter-diagnostics-toggle'));
    const json = await screen.findByTestId('matter-diagnostics-json');
    expect(json).toHaveTextContent('"unsupportedClusters": [ "0x0003" ]');
    expect(json).toHaveTextContent('"missing": [ "attribute:powerSource.batPercentRemaining" ]');
    const provenance = await screen.findByTestId('matter-diagnostics-provenance');
    expect(provenance).toHaveTextContent('Endpoint 1: capability values and their source');
    expect(provenance).toHaveTextContent('"stateKey": "temperatureMeasurement.measuredValue"');
    expect(provenance).toHaveTextContent('"clusterId": "0x0402"');
    expect(devices.getEndpointState).toHaveBeenCalledTimes(1);
    expect([...live.active].filter((entry) => entry.identifier === '1-1')).toHaveLength(1);
  });
});
