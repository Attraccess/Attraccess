// @vitest-environment jsdom
// The filament and the movement dialog of the machine page.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMachineView, operatePrinter, PrintersApiError, type Capability, type MachineView } from '../../api';
import { fetchSlicer } from '../../slicer/slicerApi';
import { machineView, mount } from '../../test-utils';
import { PrinterPanel } from '../PrinterPanel';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  fetchMachineView: vi.fn(),
  operatePrinter: vi.fn(),
}));
vi.mock('../../slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('../../slicer/slicerApi')>()),
  fetchSlicer: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-sdk', async (original) => ({
  ...(await original<typeof import('@attraccess/plugins-frontend-sdk')>()),
  usePluginLiveUpdates: vi.fn(),
}));

const HANDLING: Capability[] = [
  'load',
  'slot-settings',
  'rfid',
  'drying',
  'filament-retry',
  'extrude',
  'move',
  'nozzle-heat',
  'bed-heat',
];

const changer = {
  id: 0,
  name: 'AMS 2 Pro',
  humidityPercent: 37,
  temperature: 24,
  drying: { active: false, minutesLeft: null, maxTemperature: 65, blocked: null },
};

const idle: MachineView = {
  ...machineView,
  state: 'idle',
  faults: [],
  capabilities: [...machineView.capabilities, 'materials', ...HANDLING],
  temperatures: { nozzle: 24, nozzleTarget: 0, bed: 23, bedTarget: 0, chamber: null },
  homed: true,
  bedAxis: 'z',
  materials: [
    { slot: 0, name: 'Slot 1', type: 'PLA', color: '#000000', loaded: true, active: true, changer: 0 },
    { slot: 1, name: 'Slot 2', type: 'PETG', color: '#ffffff', loaded: true, changer: 0, remainingPercent: 40 },
    {
      slot: 2,
      name: 'Slot 3',
      type: 'PLA',
      color: '#c12e1f',
      loaded: true,
      identified: true,
      changer: 0,
      drying: { temperature: 60, hours: 6 },
    },
    { slot: 254, name: 'External spool', type: null, color: null, loaded: false, changer: null },
  ],
  filament: { operation: null, changers: [changer], problem: null },
};

const show = (patch: Partial<MachineView> = {}) => {
  vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, ...patch });
  return mount(<PrinterPanel resourceId={1} />);
};
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const sent = () => vi.mocked(operatePrinter).mock.calls.map(([, operation]) => operation);
const isDisabled = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name }).disabled;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSlicer).mockResolvedValue(null);
  vi.mocked(operatePrinter).mockResolvedValue({ result: 'done' });
});
afterEach(cleanup);

it('lists the loaded materials with their colour in words and marks the one in the print head', async () => {
  show();
  const items = within(await screen.findByRole('list', { name: 'Loaded material' })).getAllByRole('listitem');
  expect(items.map((item) => item.textContent)).toEqual([
    'Slot 1PLA, BlackIn the print head',
    'Slot 2PETG, White · 40 % left',
    'Slot 3PLA, Red',
  ]);
});

describe('who gets the buttons', () => {
  it.each<[string, Partial<MachineView>]>([
    ['while printing', { state: 'printing' }],
    ['after an error', { state: 'error' }],
    ['without the right', { rights: { ...idle.rights, control: false } }],
    ['on a printer that only reports', { controllable: false }],
    ['on a printer that can none of it', { capabilities: ['pause', 'cancel'] }],
  ])('nobody %s', async (_when, patch) => {
    show(patch);
    await screen.findByText('Ender');
    expect(screen.queryByRole('button', { name: 'Filament' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move and heat' })).toBeNull();
  });
});

describe('the filament dialog', () => {
  it('loads the chosen slot and offers to unload the active one', async () => {
    show();
    await press('Filament');
    fireEvent.click(await screen.findByRole('option', { name: /Slot 2/ }));
    await press('Load');
    await waitFor(() => expect(sent()).toEqual([{ action: 'load', slot: 1 }]));
    fireEvent.click(screen.getByRole('option', { name: /Slot 1/ }));
    expect(screen.queryByRole('button', { name: 'Load' })).toBeNull();
    await press('Unload');
    await waitFor(() => expect(sent()).toHaveLength(2));
  });

  it('sends once when pressed twice', async () => {
    vi.mocked(operatePrinter).mockReturnValue(new Promise(() => undefined));
    show();
    await press('Filament');
    fireEvent.click(await screen.findByRole('option', { name: /Slot 2/ }));
    const load = await screen.findByRole('button', { name: 'Load' });
    fireEvent.click(load);
    fireEvent.click(load);
    expect(sent()).toHaveLength(1);
  });

  it('shows what is going on and takes no other command meanwhile', async () => {
    show({ filament: { operation: { step: 'heating', slot: 1 }, changers: [changer], problem: null } });
    await press('Filament');
    expect((await screen.findAllByText('Heating · Slot 2')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('option', { name: /Slot 2/ }));
    expect(isDisabled('Load')).toBe(true);
    expect(isDisabled('Read spool again')).toBe(true);
  });

  it('changes material and colour of a slot', async () => {
    show();
    await press('Filament');
    fireEvent.click(await screen.findByRole('option', { name: /Slot 2/ }));
    await press('Change material');
    fireEvent.click(screen.getByRole('option', { name: /^Red/ }));
    await press('Save');
    await waitFor(() => expect(sent()).toEqual([{ action: 'slot', slot: 1, material: 'PETG', color: '#c12e1f' }]));
    expect(await screen.findByRole('button', { name: 'Change material' })).toBeTruthy();
  });

  it('takes a material that is typed and not picked', async () => {
    show();
    await press('Filament');
    fireEvent.click(await screen.findByRole('option', { name: /Slot 2/ }));
    await press('Change material');
    const input = screen.getByRole('combobox', { name: 'Material' });
    fireEvent.change(input, { target: { value: 'abs' } });
    fireEvent.blur(input);
    await press('Save');
    await waitFor(() => expect(sent()).toMatchObject([{ action: 'slot', slot: 1, material: 'ABS' }]));
  });

  it('explains why a spool with a tag cannot be changed', async () => {
    show();
    await press('Filament');
    fireEvent.click(await screen.findByRole('option', { name: /Slot 3/ }));
    expect(screen.getByText(/knows this spool by its tag/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change material' })).toBeNull();
  });

  it('dries with what the spools ask for, within the limits, and stops', async () => {
    const { client } = show();
    await press('Filament');
    expect(await screen.findByText('Humidity 37 % · 24 °C')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '25' } });
    expect(isDisabled('Start drying')).toBe(true);
    fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '5' } });
    await press('Start drying');
    await waitFor(() => expect(sent()).toEqual([{ action: 'dry', changer: 0, celsius: 60, hours: 5 }]));
    const drying = { ...changer, drying: { ...changer.drying, active: true, minutesLeft: 90 } };
    vi.mocked(fetchMachineView).mockResolvedValue({
      ...idle,
      filament: { operation: null, changers: [drying], problem: null },
    });
    await client.invalidateQueries();
    expect(await screen.findByText(/Drying filament, 1 h 30 min left/)).toBeTruthy();
    await press('Stop drying');
    await waitFor(() => expect(sent()).toHaveLength(2));
  });

  it('heats only when the printer does not set the nozzle itself', async () => {
    show({ filament: { operation: { step: 'loading', slot: 1 }, changers: [], problem: null } });
    await press('Move and heat');
    expect(await screen.findByRole('button', { name: 'Off' })).toHaveProperty('disabled', true);
    expect(screen.getByText(/^The filament is being changed/)).toBeTruthy();
  });

  it('asks what the printer asks, with the answers it understands', async () => {
    const advice = { en: 'Pull out the filament.', de: 'Ziehen Sie das Filament heraus.' };
    show({
      state: 'paused',
      filament: {
        operation: null,
        changers: [],
        problem: { code: 'waiting', text: 'Print error 07FF-C003', advice, answers: ['retry', 'abort'] },
      },
    });
    await press('Filament');
    expect(await screen.findByText('Pull out the filament.')).toBeTruthy();
    expect(screen.getByText('Print error 07FF-C003')).toBeTruthy();
    // Nothing the printer would not understand.
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done, continue' })).toBeNull();
    await press('Retry');
    await waitFor(() => expect(sent()).toEqual([{ action: 'retry' }]));
  });

  it('tells how to do it by hand where the printer has no command for it', async () => {
    show({ capabilities: ['extrude', 'nozzle-heat'], materials: [] });
    await press('Filament');
    expect(await screen.findByText(/push the filament into the print head/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load' })).toBeNull();
    await press('Move and heat');
    expect(await screen.findByRole('heading', { name: 'Temperatures' })).toBeTruthy();
  });

  it('shows a refusal', async () => {
    vi.mocked(operatePrinter).mockRejectedValue(
      new PrintersApiError('no', 409, 'busy', undefined, { en: 'The printer is busy.' }),
    );
    show();
    await press('Filament');
    fireEvent.click(await screen.findByRole('option', { name: /Slot 2/ }));
    await press('Load');
    expect(await screen.findByText('The printer is busy.')).toBeTruthy();
  });
});

describe('the movement and heat dialog', () => {
  it('heats by preset and by number within the limits of the printer', async () => {
    show({ maxTemperatures: { nozzle: 240, bed: null } });
    await press('Move and heat');
    await press('PLA 220/60 °C');
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(isDisabled('ABS 250/90 °C')).toBe(true);
    const nozzle = screen.getByLabelText('Nozzle, target in °C');
    fireEvent.change(nozzle, { target: { value: '241' } });
    expect(isDisabled('Set Nozzle')).toBe(true);
    fireEvent.change(nozzle, { target: { value: '200' } });
    await press('Set Nozzle');
    await waitFor(() => expect(sent()).toHaveLength(3));
    await press('Off');
    await waitFor(() => expect(sent()).toHaveLength(5));
    expect(sent().slice(2)).toEqual([
      { action: 'temperature', heater: 'nozzle', celsius: 200 },
      { action: 'temperature', heater: 'nozzle', celsius: 0 },
      { action: 'temperature', heater: 'bed', celsius: 0 },
    ]);
  });

  it('pushes filament only through a hot nozzle', async () => {
    const { client } = show();
    await press('Move and heat');
    expect(await screen.findByText('Heat the nozzle to at least 170 °C first.')).toBeTruthy();
    expect(isDisabled('Extrude')).toBe(true);
    const temperatures = { nozzle: 215, nozzleTarget: 220, bed: 23, bedTarget: 0, chamber: null };
    vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, temperatures });
    await client.invalidateQueries();
    await waitFor(() => expect(isDisabled('Retract')).toBe(false));
    const amounts = within(screen.getByRole('radiogroup', { name: 'Amount' }));
    fireEvent.click(amounts.getByRole('radio', { name: '10 mm' }));
    await press('Retract');
    await waitFor(() => expect(sent()).toEqual([{ action: 'extrude', millimetres: -10 }]));
  });

  it('moves only after somebody ticked that nothing is in the way', async () => {
    show();
    await press('Move and heat');
    await screen.findByRole('heading', { name: 'Movement' });
    expect(isDisabled('Home all axes')).toBe(true);
    expect(isDisabled('Head left')).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Nothing is in the way/ }));
    await press('Head left');
    await waitFor(() => expect(sent()).toEqual([{ action: 'move', axis: 'x', millimetres: -1 }]));
    const steps = within(screen.getByRole('radiogroup', { name: 'Step' }));
    fireEvent.click(steps.getByRole('radio', { name: '50 mm' }));
    expect(isDisabled('Bed down')).toBe(true);
    await press('Head back');
    await waitFor(() => expect(sent()).toHaveLength(2));
  });

  it('asks for the start position first and names the bed where the bed moves', async () => {
    show({ homed: false, bedAxis: 'y' });
    await press('Move and heat');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Nothing is in the way/ }));
    expect(isDisabled('Bed forward')).toBe(true);
    expect(isDisabled('Head up')).toBe(true);
    await press('Home all axes');
    await waitFor(() => expect(sent()).toEqual([{ action: 'home' }]));
  });

  it('does not move over a paused print, but heats', async () => {
    show({ state: 'paused' });
    await press('Move and heat');
    expect(await screen.findByText('The axes cannot be moved while a print is paused.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Head left' })).toBeNull();
    expect(isDisabled('PLA 220/60 °C')).toBe(false);
  });

  it('says so when the printer begins to print meanwhile', async () => {
    const { client } = show();
    await press('Move and heat');
    await screen.findByRole('heading', { name: 'Movement' });
    vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, state: 'printing' });
    await client.invalidateQueries();
    expect(await screen.findByText(/not possible at the moment/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Movement' })).toBeNull();
  });
});
