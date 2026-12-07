// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandOutcomeView } from '../../shared/profiles';
import type { CapabilityState } from './devices/api';
import { COMMAND_POLL_MS } from './devices/useCommandRunner';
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

const command = (id: string, label: string, reason: 'unreachable' | null = null) => ({
  id,
  name: id,
  labelKey: label,
  clusterId: 6,
  commandId: 1,
  kind: 'invoke' as const,
  available: reason === null,
  reason,
  arguments: [],
});

const capability = (
  key: 'onOff' | 'dimmable',
  list: ReturnType<typeof command>[],
  valueKey: string,
): CapabilityState => ({
  key,
  group: 'actuator',
  labelKey: `profiles.${key}.label`,
  variant: null,
  variantLabelKey: null,
  support: 'supported',
  tested: 'not_tested',
  missing: [],
  safetyClass: 'non_safety',
  warning: 'nonSafety',
  commands: list,
  primaryValue: valueKey,
  values: [
    {
      key: valueKey,
      labelKey: `profiles.${key}.values.${valueKey}`,
      value: null,
      unit: null,
      unknownReason: 'not_reported',
      quality: null,
      freshness: 'unknown',
      observedAt: null,
      constraints: null,
      fault: null,
      uncertainActuation: false,
      alarm: false,
      attention: false,
      raw: { clusterId: 6, attributeId: 0, stateKey: 'onOff.onOff', value: null, source: null },
    },
  ],
});

const onOff = capability(
  'onOff',
  [
    command('on', 'profiles.onOff.commands.on'),
    command('off', 'profiles.onOff.commands.off'),
    command('toggle', 'profiles.onOff.commands.toggle', 'unreachable'),
  ],
  'on',
);
const dimmable = capability(
  'dimmable',
  [command('moveToLevelWithOnOff', 'profiles.dimmable.commands.moveToLevelWithOnOff')],
  'level',
);

const view = (overrides: Partial<CommandOutcomeView> = {}): CommandOutcomeView => ({
  commandId: '00000000-0000-4000-8000-000000000001',
  correlationId: null,
  nodeId: '1',
  endpointId: 1,
  profileKey: 'onOff',
  command: 'on',
  args: {},
  origin: 'direct',
  confirmationGiven: true,
  requestedValue: true,
  requestedAt: '2026-12-05T10:00:00.000Z',
  requestedBy: 1,
  phase: 'settled',
  result: 'confirmed',
  reason: null,
  acceptedAt: null,
  rejectedAt: null,
  rejectedStatus: null,
  reportedAt: null,
  reportedValue: true,
  timedOutAt: null,
  lateReport: null,
  uncertainActuation: false,
  ...overrides,
});

function mockDevice() {
  devices.getNode.mockResolvedValue(
    detail('1', {
      endpoints: [endpoint(1, { profile: 'dimmable', profiles: [onOff, dimmable] })],
    }),
  );
  devices.getEndpointState.mockResolvedValue({
    nodeId: '1',
    endpointId: 1,
    states: [],
    capabilities: [onOff, dimmable],
  });
}

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
  mockDevice();
  commands.executeCommand.mockResolvedValue(view());
  commands.getCommand.mockResolvedValue(view());
  commands.readEndpoint.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const open = async () => {
  const rendered = renderMatter('/matter/devices/1');
  await screen.findAllByTestId('matter-capability');
  return rendered;
};

const unlock = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByTestId('matter-unlock-controls'));
  await user.click(within(await screen.findByTestId('matter-unlock-ack')).getByRole('checkbox'));
  await user.click(screen.getByTestId('matter-unlock-confirm'));
  await screen.findByTestId('matter-lock-controls');
};

describe('Matter test controls', () => {
  it('are hidden without matter.devices.command-direct, while Read now stays', async () => {
    signIn(...ALL_KEYS.filter((key) => key !== 'matter.devices.command-direct'));
    await open();
    expect(screen.queryByTestId('matter-test-controls')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-unlock-controls')).not.toBeInTheDocument();
    expect(screen.getByTestId('matter-read-now')).toBeInTheDocument();
  });

  it('lock again when the device cannot be read for a while (the sidecar was away)', async () => {
    const user = userEvent.setup();
    const { live } = await open();
    await unlock(user);
    expect(screen.getByTestId('matter-command-on')).toBeEnabled();
    devices.getNode.mockRejectedValue(new MatterApiError('Raw.', 503, 'sidecar_unavailable'));
    act(() => live.push('devices'));
    expect(await screen.findByTestId('matter-device-error')).toBeInTheDocument();
    mockDevice();
    act(() => live.push('devices'));
    await screen.findAllByTestId('matter-capability');
    expect(screen.getByTestId('matter-command-on')).toBeDisabled();
    expect(screen.getByTestId('matter-unlock-controls')).toBeInTheDocument();
  });

  it('start locked and unlock only through the dialog with its checkbox; no dialog per command', async () => {
    const user = userEvent.setup();
    await open();
    expect(screen.getByTestId('matter-command-on')).toBeDisabled();
    expect(screen.getAllByTestId('matter-test-controls-not-safety')[0]).toHaveTextContent(
      'not a machine-safety control',
    );

    await user.click(screen.getByTestId('matter-unlock-controls'));
    const dialog = await screen.findByTestId('matter-unlock-dialog');
    expect(dialog).toHaveTextContent('not a machine-safety control');
    expect(dialog).toHaveTextContent('never repeated');
    expect(screen.getByTestId('matter-unlock-confirm')).toBeDisabled();
    await user.click(within(screen.getByTestId('matter-unlock-ack')).getByRole('checkbox'));
    await user.click(screen.getByTestId('matter-unlock-confirm'));

    await user.click(await screen.findByTestId('matter-command-on'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(commands.executeCommand).toHaveBeenCalledWith('1', 1, {
      commandId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      profileKey: 'onOff',
      command: 'on',
      args: undefined,
      confirm: true,
    });
    expect(await screen.findByTestId('matter-command-outcome')).toHaveTextContent('Confirmed');
    // Announced by screen readers.
    expect(screen.getByTestId('matter-command-outcome').closest('[role="status"]')).not.toBeNull();
    // A command the device cannot take stays disabled, with the reason in plain words.
    expect(screen.getByTestId('matter-command-toggle')).toBeDisabled();
    expect(screen.getByTestId('matter-command-unavailable')).toHaveTextContent('not reachable');

    await user.click(screen.getByTestId('matter-lock-controls'));
    expect(screen.getByTestId('matter-command-on')).toBeDisabled();
  });

  it('are locked again after leaving the page', async () => {
    const user = userEvent.setup();
    const first = await open();
    await unlock(user);
    first.unmount();
    await open();
    expect(screen.getByTestId('matter-command-on')).toBeDisabled();
  });

  it('are locked again after the browser history moved to another device and back', async () => {
    const user = userEvent.setup();
    devices.getNode.mockImplementation(async (id: string) =>
      detail(id, { endpoints: [endpoint(1, { profile: 'dimmable', profiles: [onOff, dimmable] })] }),
    );
    const page = renderMatter('/matter/devices/1', { before: '/matter/devices/2' });
    await screen.findAllByTestId('matter-capability');
    await unlock(user);

    page.back();
    await waitFor(() => expect(devices.getNode).toHaveBeenLastCalledWith('2'));
    expect(await screen.findByTestId('matter-command-on')).toBeDisabled();
    page.forward();
    await waitFor(() => expect(devices.getNode).toHaveBeenLastCalledWith('1'));
    expect(await screen.findByTestId('matter-command-on')).toBeDisabled();
    expect(screen.getByTestId('matter-unlock-controls')).toBeInTheDocument();
  });

  it('keep the keyboard focus on the pressed button while it sends', async () => {
    const user = userEvent.setup();
    let answer: (value: CommandOutcomeView) => void = () => undefined;
    commands.executeCommand.mockReturnValue(new Promise<CommandOutcomeView>((resolve) => (answer = resolve)));
    await open();
    await unlock(user);
    const on = screen.getByTestId('matter-command-on');
    on.focus();
    await user.keyboard('{Enter}');
    expect(on).toHaveAttribute('data-pending', 'true');
    expect(on).toHaveFocus();
    expect(screen.getByTestId('matter-command-off')).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(commands.executeCommand).toHaveBeenCalledTimes(1);

    await act(async () => answer(view()));
    expect(on).toHaveFocus();
    expect(screen.getByTestId('matter-command-off')).toBeEnabled();
  });

  it('send a level for a dimmer', async () => {
    const user = userEvent.setup();
    await open();
    await unlock(user);
    const send = screen.getByTestId('matter-command-moveToLevelWithOnOff');
    expect(send).toBeDisabled();
    const input = within(screen.getByTestId('matter-command-level')).getByRole('spinbutton');
    await user.type(input, '300');
    expect(send).toBeDisabled();
    await user.clear(input);
    await user.type(input, '40');
    await user.click(send);
    expect(commands.executeCommand).toHaveBeenCalledWith(
      '1',
      1,
      expect.objectContaining({ profileKey: 'dimmable', command: 'moveToLevelWithOnOff', args: { level: 40 } }),
    );
  });

  it('use a fresh command ID per action and the same one while an action got no answer', async () => {
    const user = userEvent.setup();
    await open();
    await unlock(user);
    const on = screen.getByTestId('matter-command-on');
    commands.executeCommand.mockRejectedValueOnce(new MatterApiError('offline', 0, 'network'));
    commands.getCommand.mockRejectedValueOnce(new MatterApiError('', 404, null));
    await user.click(on);
    expect(await screen.findByTestId('matter-command-failure')).toHaveTextContent('sent at most once');
    await user.click(screen.getByTestId('matter-command-on'));
    await screen.findByTestId('matter-command-outcome');
    await user.click(screen.getByTestId('matter-command-on'));
    await waitFor(() => expect(commands.executeCommand).toHaveBeenCalledTimes(3));
    const ids = commands.executeCommand.mock.calls.map(([, , body]) => body.commandId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
  });

  it('send a double click once', async () => {
    const user = userEvent.setup();
    let answer!: (value: CommandOutcomeView) => void;
    commands.executeCommand.mockReturnValue(new Promise<CommandOutcomeView>((resolve) => (answer = resolve)));
    await open();
    await unlock(user);
    await user.dblClick(screen.getByTestId('matter-command-on'));
    expect(commands.executeCommand).toHaveBeenCalledTimes(1);
    await act(async () => answer(view()));
  });

  it('keep following a pending command when the next one is refused', async () => {
    const user = userEvent.setup();
    commands.executeCommand
      .mockResolvedValueOnce(view({ phase: 'accepted', result: null }))
      .mockRejectedValueOnce(new MatterApiError('x', 409, 'command_in_flight'));
    commands.getCommand.mockResolvedValue(view({ phase: 'accepted', result: null }));
    await open();
    await unlock(user);
    await user.click(screen.getByTestId('matter-command-on'));
    await screen.findByTestId('matter-command-outcome');
    await user.click(screen.getByTestId('matter-command-off'));
    expect(await screen.findByTestId('matter-command-failure')).toHaveTextContent('has not finished');
    expect(screen.getByTestId('matter-command-outcome')).toHaveTextContent('waiting for confirmation');

    commands.getCommand.mockResolvedValue(view({ result: 'contradicted' }));
    await waitFor(
      () => expect(screen.getByTestId('matter-command-outcome')).toHaveTextContent('reports a different value'),
      { timeout: COMMAND_POLL_MS * 3 },
    );
    expect(screen.getByTestId('matter-command-failure')).toBeInTheDocument();
  }, 20_000);

  it('say that the permission is missing when the server answers 403 without a code', async () => {
    const user = userEvent.setup();
    commands.executeCommand.mockRejectedValue(new MatterApiError('Insufficient permissions', 403, null));
    await open();
    await unlock(user);
    await user.click(screen.getByTestId('matter-command-off'));
    expect(await screen.findByTestId('matter-command-failure')).toHaveTextContent(
      'not allowed to send direct commands',
    );
  });

  it('show a refusal in plain words', async () => {
    const user = userEvent.setup();
    commands.executeCommand.mockRejectedValue(new MatterApiError('x', 409, 'device_stale'));
    await open();
    await unlock(user);
    await user.click(screen.getByTestId('matter-command-off'));
    expect(await screen.findByTestId('matter-command-failure')).toHaveTextContent('has not reported for longer');
  });

  it.each([
    [{ result: 'rejected', rejectedStatus: 'BUSY' }, 'rejected the command (BUSY)'],
    [{ result: 'not_sent' }, 'never reached the device'],
    [{ result: 'contradicted' }, 'reports a different value'],
    [{ result: 'unconfirmed', uncertainActuation: true }, 'not confirmed'],
    [{ result: 'uncertain', reason: 'timeout' }, 'No answer in time'],
    [{ result: 'uncertain', reason: 'sidecar_lost_before_acceptance' }, 'lost before an answer'],
    [{ result: 'uncertain', reason: 'interrupted' }, 'restarted'],
    [{ result: 'sidecar_lost_after_acceptance' }, 'Accepted, then the connection'],
    [
      { result: 'uncertain', lateReport: { at: '2026-12-05T10:00:00.000Z', value: true, matchesRequested: true } },
      'A later report shows the requested value',
    ],
    [
      { result: 'unconfirmed', lateReport: { at: '2026-12-05T10:00:00.000Z', value: false, matchesRequested: false } },
      'another value than requested',
    ],
  ] as [Partial<CommandOutcomeView>, string][])('explain the outcome %j', async (outcome, text) => {
    const user = userEvent.setup();
    commands.executeCommand.mockResolvedValue(view(outcome));
    commands.getCommand.mockResolvedValue(view(outcome));
    await open();
    await unlock(user);
    await user.click(screen.getByTestId('matter-command-on'));
    expect(await screen.findByTestId('matter-command-outcome')).toHaveTextContent(text);
  });

  it('poll an accepted command until it has a result', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    // The server answers with the ID it was given.
    commands.executeCommand.mockImplementation(async (_node, _endpoint, body) =>
      view({ commandId: body.commandId, phase: 'accepted', result: null }),
    );
    commands.getCommand.mockImplementation(async (commandId) => view({ commandId }));
    await open();
    await unlock(user);
    await user.click(screen.getByTestId('matter-command-on'));
    expect(await screen.findByTestId('matter-command-outcome')).toHaveTextContent('waiting for confirmation');
    await act(() => vi.advanceTimersByTimeAsync(COMMAND_POLL_MS));
    expect(screen.getByTestId('matter-command-outcome')).toHaveTextContent('Confirmed');
    const polls = commands.getCommand.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(COMMAND_POLL_MS * 3));
    expect(commands.getCommand.mock.calls.length).toBe(polls);
  });

  it('read the values from the device without unlocking, and explain a failed read', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByTestId('matter-read-now'));
    expect(commands.readEndpoint).toHaveBeenCalledWith('1', 1);
    await waitFor(() => expect(devices.getEndpointState).toHaveBeenCalledTimes(2));
    commands.readEndpoint.mockRejectedValueOnce(new MatterApiError('x', 409, 'device_unreachable'));
    await user.click(screen.getByTestId('matter-read-now'));
    expect(await screen.findByTestId('matter-read-error')).toHaveTextContent('did not answer');
  });
});
