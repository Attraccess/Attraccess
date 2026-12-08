// @vitest-environment jsdom
// The generic controls drawn from the profile manifest: a door lock's confirmations, its warning and refusals, a fan's
// mode choices, and a profile the renderer has never seen, drawn from its definition alone.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defineProfile,
  profileDefinition,
  type CapabilityValueState,
  type CommandAvailability,
  type CommandOutcomeView,
} from '../../shared/profiles';
import type { CapabilityState } from './devices/api';
import { CommandOutcome } from './devices/CommandOutcome';
import { CommandControl } from './devices/controls/CommandControl';
import type { CommandRunner } from './devices/useCommandRunner';
import { MatterApiError } from './matterApi';
import { detail, endpoint, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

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
const commands = vi.hoisted(() => ({ executeCommand: vi.fn(), getCommand: vi.fn(), readEndpoint: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./devices/commandApi', () => commands);
vi.mock('./fabric/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));

configure({ testIdAttribute: 'data-cy' });

const available = (
  id: string,
  labelKey: string,
  reason: CommandAvailability['reason'] = null,
  args: CommandAvailability['arguments'] = [],
): CommandAvailability => ({
  id,
  name: id,
  labelKey,
  clusterId: 0x0101,
  commandId: 0,
  kind: 'invoke',
  available: reason === null,
  reason,
  arguments: args,
});

const value = (
  key: string,
  current: CapabilityValueState['value'],
  profile = 'doorLock',
  unit: CapabilityValueState['unit'] = null,
): CapabilityValueState => ({
  key,
  labelKey: `profiles.${profile}.values.${key}`,
  value: current,
  unit,
  unknownReason: current === null ? 'not_reported' : null,
  quality: current === null ? null : 'good',
  freshness: 'fresh',
  observedAt: '2026-12-07T10:00:00.000Z',
  constraints: null,
  fault: null,
  uncertainActuation: false,
  alarm: false,
  attention: false,
  raw: null,
});

const capability = (overrides: Partial<CapabilityState>): CapabilityState => ({
  key: 'doorLock',
  group: 'actuator',
  labelKey: 'profiles.doorLock.label',
  variant: null,
  variantLabelKey: null,
  support: 'supported',
  tested: 'not_tested',
  missing: [],
  safetyClass: 'physical_security',
  warning: 'physicalSecurity',
  commands: [],
  primaryValue: 'lockState',
  values: [value('lockState', 'locked')],
  ...overrides,
});

const lock = (unbolt: CommandAvailability['reason']) =>
  capability({
    commands: [
      available('lock', 'profiles.doorLock.commands.lock'),
      available('unlock', 'profiles.doorLock.commands.unlock'),
      available('unbolt', 'profiles.doorLock.commands.unbolt', unbolt),
    ],
  });

const fan = capability({
  key: 'fan',
  labelKey: 'profiles.fan.label',
  safetyClass: 'non_safety',
  warning: 'nonSafety',
  primaryValue: 'mode',
  values: [value('mode', 'low', 'fan'), value('speed', 30, 'fan', '%'), value('speedSetting', 30, 'fan', '%')],
  commands: [
    // The device's FanModeSequence offers Off, Low, High and Auto.
    available('setMode', 'profiles.fan.commands.setMode', null, [
      { name: 'mode', available: true, min: null, max: null, step: null, options: [0, 1, 3, 5] },
    ]),
    available('setSpeed', 'profiles.fan.commands.setSpeed'),
  ],
});

const view = (overrides: Partial<CommandOutcomeView> = {}): CommandOutcomeView => ({
  commandId: '00000000-0000-4000-8000-000000000001',
  correlationId: null,
  nodeId: '1',
  endpointId: 1,
  profileKey: 'doorLock',
  command: 'unlock',
  args: {},
  origin: 'direct',
  confirmationGiven: true,
  requestedValue: 2,
  requestedAt: '2026-12-07T10:00:00.000Z',
  requestedBy: 1,
  phase: 'settled',
  result: 'confirmed',
  reason: null,
  acceptedAt: null,
  rejectedAt: null,
  rejectedStatus: null,
  reportedAt: null,
  reportedValue: 2,
  timedOutAt: null,
  lateReport: null,
  uncertainActuation: false,
  ...overrides,
});

function mockDevice(capabilities: CapabilityState[]) {
  devices.getNode.mockResolvedValue(
    detail('1', { endpoints: [endpoint(1, { profile: capabilities[0].key as 'doorLock', profiles: capabilities })] }),
  );
  devices.getEndpointState.mockResolvedValue({ nodeId: '1', endpointId: 1, states: [], capabilities });
}

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
  commands.executeCommand.mockResolvedValue(view());
  commands.getCommand.mockResolvedValue(view());
  commands.readEndpoint.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const open = async (capabilities: CapabilityState[]) => {
  mockDevice(capabilities);
  renderMatter('/matter/devices/1');
  await screen.findAllByTestId('matter-capability');
  const user = userEvent.setup();
  await user.click(screen.getByTestId('matter-unlock-controls'));
  await user.click(within(await screen.findByTestId('matter-unlock-ack')).getByRole('checkbox'));
  await user.click(screen.getByTestId('matter-unlock-confirm'));
  await screen.findByTestId('matter-lock-controls');
  return user;
};

describe('Door lock controls', () => {
  it('lock at once, but ask before every unlock and send nothing when the question is cancelled', async () => {
    const user = await open([lock(null)]);
    expect(screen.getByTestId('matter-physical-security')).toHaveTextContent('open it for real');
    expect(screen.queryByTestId('matter-capability-not-safety')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('matter-command-lock'));
    expect(commands.executeCommand).toHaveBeenLastCalledWith(
      '1',
      1,
      expect.objectContaining({ profileKey: 'doorLock', command: 'lock' }),
    );

    await user.click(screen.getByTestId('matter-command-unlock'));
    const dialog = await screen.findByTestId('matter-confirm-unlock');
    expect(dialog).toHaveTextContent('Unlock this door?');
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    expect(commands.executeCommand).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId('matter-command-unlock'));
    await user.click(
      within(await screen.findByTestId('matter-confirm-unlock')).getByRole('button', { name: 'Unlock' }),
    );
    expect(commands.executeCommand).toHaveBeenCalledTimes(2);
    expect(commands.executeCommand).toHaveBeenLastCalledWith(
      '1',
      1,
      expect.objectContaining({ command: 'unlock', confirm: true }),
    );
  });

  it('ask before Unbolt too', async () => {
    const user = await open([lock(null)]);
    await user.click(screen.getByTestId('matter-command-unbolt'));
    expect(await screen.findByTestId('matter-confirm-unbolt')).toHaveTextContent('Unbolt this door?');
  });

  it('warn readers without direct commands that the lock is physical security', async () => {
    signIn('matter.devices.read');
    mockDevice([lock(null)]);
    renderMatter('/matter/devices/1');
    await screen.findAllByTestId('matter-capability');
    expect(screen.getByTestId('matter-physical-security')).toHaveTextContent('open it for real');
    expect(screen.queryByTestId('matter-test-controls')).not.toBeInTheDocument();
  });

  it('say that a lock without the unbolting feature cannot unbolt, instead of a button', async () => {
    await open([lock('feature_missing')]);
    expect(screen.queryByTestId('matter-command-unbolt')).not.toBeInTheDocument();
    expect(screen.getByTestId('matter-command-unsupported')).toHaveTextContent('cannot unbolt');
    expect(screen.queryByTestId('matter-command-unavailable')).not.toBeInTheDocument();
  });

  it('explain that a lock requiring a PIN refuses Unlock', async () => {
    commands.executeCommand.mockRejectedValue(new MatterApiError('x', 409, 'pin_required'));
    const user = await open([lock(null)]);
    await user.click(screen.getByTestId('matter-command-unlock'));
    await user.click(
      within(await screen.findByTestId('matter-confirm-unlock')).getByRole('button', { name: 'Unlock' }),
    );
    expect(await screen.findByTestId('matter-command-failure')).toHaveTextContent('requires a PIN');
  });

  it('show a rejected Unlock as blocked, with the status the lock gave', async () => {
    const blocked = view({ result: 'rejected', rejectedStatus: 'BUSY', rejectedAt: '2026-12-07T10:00:01.000Z' });
    commands.executeCommand.mockResolvedValue(blocked);
    commands.getCommand.mockResolvedValue(blocked);
    const user = await open([lock(null)]);
    await user.click(screen.getByTestId('matter-command-unlock'));
    await user.click(
      within(await screen.findByTestId('matter-confirm-unlock')).getByRole('button', { name: 'Unlock' }),
    );
    const outcome = await screen.findByTestId('matter-command-outcome');
    expect(outcome).toHaveAttribute('data-result', 'rejected');
    expect(outcome).toHaveTextContent('Blocked: the lock refused or could not move (BUSY)');
    expect(outcome).not.toHaveTextContent('The device rejected the command');
  });
});

describe('The last command', () => {
  it('names its arguments as entered, converted back from the wire with their units', () => {
    const runner: CommandRunner = {
      view: view({
        profileKey: 'colorLight',
        command: 'moveToColorTemperature',
        args: { colorTemperatureMireds: 250, transitionTime: 5 },
      }),
      failure: null,
      unanswered: false,
      sending: null,
      send: vi.fn(),
    };
    render(<CommandOutcome runner={runner} profile={profileDefinition('colorLight')} />);
    const outcome = screen.getByTestId('matter-command-outcome');
    expect(outcome).toHaveTextContent('Last command: Set white tone, ');
    expect(outcome).toHaveTextContent('4,000 K');
    expect(outcome).toHaveTextContent('Transition time (tenths of a second): 5');
    expect(outcome).not.toHaveTextContent('250');
  });

  it('leaves out the wire values of a picked colour, which have no unit to show them in', () => {
    const runner: CommandRunner = {
      view: view({ profileKey: 'colorLight', command: 'moveToHueAndSaturation', args: { hue: 0, saturation: 254 } }),
      failure: null,
      unanswered: false,
      sending: null,
      send: vi.fn(),
    };
    render(<CommandOutcome runner={runner} profile={profileDefinition('colorLight')} />);
    const outcome = screen.getByTestId('matter-command-outcome');
    expect(outcome).toHaveTextContent('Last command: Set colour');
    expect(outcome).not.toHaveTextContent('254');
  });
});

describe('Fan controls', () => {
  it('offer only the modes of the fan, start at the current mode and write the chosen one', async () => {
    const user = await open([fan]);
    const modes = within(screen.getByTestId('matter-command-mode'));
    expect(modes.getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual(['0', '1', '3', '5']);
    expect(modes.getByRole('radio', { checked: true })).toHaveAttribute('value', '1');
    await user.click(modes.getAllByRole('radio')[3]);
    await user.click(screen.getByTestId('matter-command-setMode'));
    expect(commands.executeCommand).toHaveBeenLastCalledWith(
      '1',
      1,
      expect.objectContaining({ profileKey: 'fan', command: 'setMode', args: { mode: 5 } }),
    );
  });

  it('start the speed at its current setting and refuse a value out of range', async () => {
    const user = await open([fan]);
    const input = within(screen.getByTestId('matter-command-percent')).getByRole('spinbutton');
    expect(input).toHaveValue(30);
    await user.clear(input);
    await user.type(input, '101');
    expect(screen.getByTestId('matter-command-setSpeed')).toBeDisabled();
    await user.clear(input);
    await user.type(input, '80');
    await user.click(screen.getByTestId('matter-command-setSpeed'));
    expect(commands.executeCommand).toHaveBeenLastCalledWith(
      '1',
      1,
      expect.objectContaining({ command: 'setSpeed', args: { percent: 80 } }),
    );
  });
});

describe('A profile the renderer has never seen', () => {
  // Defined only here: no component knows it. Its controls come from the manifest alone.
  const SPRINKLER = defineProfile({
    key: 'testSprinkler' as never,
    group: 'actuator',
    labelKey: 'profiles.valve.label',
    descriptionKey: 'profiles.valve.description',
    clusters: { required: ['valveConfigurationAndControl'], anyOf: [] },
    understoodFeatures: {},
    variants: [],
    values: [
      {
        key: 'level',
        type: 'number',
        unit: '%',
        labelKey: 'profiles.valve.values.level',
        sources: [{ cluster: 'valveConfigurationAndControl', attribute: 'currentLevel' }],
        presence: 'required',
      },
    ],
    primaryValue: 'level',
    commands: [
      {
        kind: 'invoke',
        id: 'spray',
        name: 'Open',
        labelKey: 'profiles.valve.commands.open',
        cluster: 'valveConfigurationAndControl',
        commandId: 0,
        control: 'button',
        args: [
          {
            name: 'targetLevel',
            type: 'integer',
            required: true,
            min: 1,
            max: 100,
            labelKey: 'profiles.valve.args.targetLevel',
            control: 'slider',
            unit: '%',
            reflects: 'level',
          },
          {
            name: 'gentle',
            type: 'boolean',
            required: false,
            labelKey: 'profiles.valve.args.openDuration',
          },
        ],
        effect: { value: 'level', requested: { arg: 'targetLevel' } },
      },
    ],
    safetyClass: 'non_safety',
    warning: 'nonSafety',
  });

  it('draws its arguments by control kind and sends them in wire units', async () => {
    const runner: CommandRunner = { view: null, failure: null, unanswered: false, sending: null, send: vi.fn() };
    const user = userEvent.setup();
    render(
      <CommandControl
        command={SPRINKLER.commands[0]}
        availability={available('spray', 'profiles.valve.commands.open')}
        values={[value('level', 40, 'valve', '%')]}
        unlocked
        runner={runner}
      />,
    );
    const level = screen.getByTestId('matter-command-targetLevel');
    expect(level).toHaveAttribute('data-kind', 'slider');
    expect(within(level).getByRole('slider')).toBeInTheDocument();
    expect(within(level).getByRole('spinbutton')).toHaveValue(40);
    await user.click(within(screen.getByTestId('matter-command-gentle')).getByRole('switch'));
    await user.click(screen.getByTestId('matter-command-spray'));
    expect(runner.send).toHaveBeenCalledWith('spray', { targetLevel: 40, gentle: true });
  });
});
