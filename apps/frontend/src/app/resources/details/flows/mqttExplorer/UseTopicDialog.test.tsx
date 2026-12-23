import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FitViewOptionsContext } from '../canvas/fitViewOptionsContext';
import { UseTopicDialog } from './UseTopicDialog';

const state = vi.hoisted(() => ({
  devices: [] as unknown[],
  nodes: [] as unknown[],
  updateNodeData: vi.fn(),
  addStartNode: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  apiError: vi.fn(),
  fitViewOptions: undefined as object | undefined,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useMqttDevicesGetAll: () => ({ data: state.devices }),
  useMqttDevicesCreateOne: () => ({ mutateAsync: state.create }),
  useMqttDevicesUpdateOne: () => ({ mutateAsync: state.update }),
}));
vi.mock('../../../../devices/shared/useRefreshDevices', () => ({ useRefreshDevices: () => state.refresh }));
vi.mock('../context/index', () => ({
  useFlowContext: () => ({ nodes: state.nodes, updateNodeData: state.updateNodeData }),
}));
vi.mock('../canvas/useFlowLayoutActions', () => ({
  useFlowLayoutActions: (fitViewOptions: object) => {
    state.fitViewOptions = fitViewOptions;
    return { addStartNode: state.addStartNode };
  },
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));

const lamp = {
  id: 'lamp',
  name: 'Lamp',
  definition: {
    discoveryId: null,
    serverId: 3,
    availability: null,
    states: [],
    events: [],
    actions: [],
  },
};
const onClose = vi.fn();
const show = (payload: string | null = '{"power":5}') => {
  render(
    <FitViewOptionsContext.Provider value={{ padding: 0.3 }}>
      <UseTopicDialog serverId={3} message={{ topic: 'shop/lamp', payload }} onClose={onClose} />
    </FitViewOptionsContext.Provider>,
  );
  return userEvent.setup();
};
const submit = () => screen.getByRole('button', { name: 'Use topic' });

beforeEach(() => {
  vi.clearAllMocks();
  state.devices = [];
  state.nodes = [];
  state.create.mockResolvedValue({ id: 'new-device' });
  state.update.mockResolvedValue({});
});
afterEach(cleanup);

describe('UseTopicDialog', () => {
  it('creates a device with the topic as an event and adds a node for it', async () => {
    const user = show();
    expect(submit()).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: /Name of the device/ }), 'Workshop lamp');
    await user.click(submit());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(state.create).toHaveBeenCalledWith({
      body: {
        name: 'Workshop lamp',
        definition: expect.objectContaining({
          serverId: 3,
          events: [expect.objectContaining({ key: 'lamp', name: 'lamp' })],
        }),
      },
    });
    expect(state.refresh).toHaveBeenCalledOnce();
    expect(state.fitViewOptions).toEqual({ padding: 0.3 });
    expect(state.addStartNode).toHaveBeenCalledWith('input.device.event', {
      provider: 'mqtt',
      deviceId: 'new-device',
      part: 'main',
      event: 'lamp',
      label: 'device',
    });
  });

  it('adds a value of the message as a state to the device of the flow and points a node at it', async () => {
    state.devices = [{ ...lamp, id: 'other', name: 'Other' }, lamp];
    state.nodes = [
      {
        id: 'n1',
        type: 'processing.device.read-state',
        data: { provider: 'mqtt', deviceId: 'lamp', label: 'power' },
      },
      { id: 'n2', type: 'input.button', data: {} },
    ];
    const user = show();
    // The device the flow already uses is chosen.
    expect(screen.getByRole('button', { name: /Lamp Device/ })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'State' }));
    await user.click(screen.getByRole('button', { name: /Value in the message/ }));
    await user.click(screen.getByRole('option', { name: 'power: 5' }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('power');
    await user.type(screen.getByRole('textbox', { name: 'Unit (optional)' }), 'W');
    await user.click(screen.getByRole('button', { name: /Add a new node/ }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2);
    await user.click(screen.getByRole('option', { name: 'Read device state · power' }));
    await user.click(submit());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(state.update).toHaveBeenCalledWith({
      path: { id: 'lamp' },
      body: {
        name: 'Lamp',
        definition: expect.objectContaining({
          states: [expect.objectContaining({ key: 'power', type: 'number', unit: 'W' })],
        }),
      },
    });
    expect(state.updateNodeData).toHaveBeenCalledWith('n1', {
      provider: 'mqtt',
      deviceId: 'lamp',
      part: 'main',
      state: 'power',
      label: 'power',
    });
    expect(state.addStartNode).not.toHaveBeenCalled();
  });

  it.each([
    ['number', [], { startWhen: 'above', limit: 100, hysteresis: 5 }],
    ['text', [/start on any change/], {}],
  ])('keeps the settings that fit a state of the type %s and names the others', async (type, notices, condition) => {
    state.devices = [lamp];
    const others = { minimumInterval: 60, checkCurrent: true, label: 'meter' };
    const data = { provider: 'shelly', deviceId: 'plug', part: 'switch:0', state: 'power', ...others };
    const start = { startWhen: 'above', limit: 100, hysteresis: 5 };
    state.nodes = [{ id: 'n1', type: 'input.device.state-changed', data: { ...data, ...start } }];
    const user = show(type === 'number' ? '120' : 'running');
    await user.click(screen.getByRole('button', { name: /New device Device/ }));
    await user.click(screen.getByRole('option', { name: 'Lamp' }));
    await user.click(screen.getByRole('radio', { name: 'State' }));
    expect(screen.queryByText(/settings of the node/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /Add a new node/ }));
    await user.click(screen.getByRole('option', { name: /meter/ }));
    for (const notice of notices) expect(screen.getByText(notice)).toBeInTheDocument();
    if (notices.length === 0) expect(screen.getByText(/settings of the node stay/)).toBeInTheDocument();
    await user.click(submit());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(state.updateNodeData).toHaveBeenCalledWith('n1', {
      ...others,
      ...condition,
      provider: 'mqtt',
      deviceId: 'lamp',
      part: 'main',
      state: 'lamp',
    });
  });

  it('offers and suggests only devices on the server of the topic', async () => {
    const elsewhere = {
      ...lamp,
      id: 'elsewhere',
      name: 'Elsewhere',
      definition: { ...lamp.definition, serverId: 4 },
    };
    state.devices = [elsewhere, lamp];
    state.nodes = [{ id: 'n1', type: 'input.device.event', data: { provider: 'mqtt', deviceId: 'elsewhere' } }];
    const user = show();
    // The flow uses a device on another server, so a new device is suggested.
    await user.click(screen.getByRole('button', { name: /New device Device/ }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Lamp', 'New device']);
  });

  it('stays open and shows why when the device cannot be saved', async () => {
    state.devices = [lamp];
    state.update.mockRejectedValueOnce(new Error('forbidden'));
    const user = show(null);
    await user.click(screen.getByRole('button', { name: /New device Device/ }));
    await user.click(screen.getByRole('option', { name: 'Lamp' }));
    await user.click(submit());
    await waitFor(() => expect(state.apiError).toHaveBeenCalledOnce());
    expect(onClose).not.toHaveBeenCalled();
    expect(state.addStartNode).not.toHaveBeenCalled();
    expect(submit()).toBeEnabled();
  });
});
