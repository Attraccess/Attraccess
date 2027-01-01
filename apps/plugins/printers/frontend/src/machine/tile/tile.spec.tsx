// @vitest-environment jsdom
// The screens Filament, Heat and Move of the printer tile.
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
    { slot: 0, name: 'A1', type: 'PLA', color: '#000000', loaded: true, active: true, changer: 0 },
    { slot: 1, name: 'A2', type: 'PETG', color: '#ffffff', loaded: true, changer: 0, remainingPercent: 40 },
    {
      slot: 2,
      name: 'A3',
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
const open = async (name: string) => fireEvent.click(await screen.findByRole('tab', { name }));
const loadedBar = () => document.querySelector('[data-cy="printers-loaded"]')?.textContent;
const litLines = () =>
  [...document.querySelectorAll('[data-cy^="printers-line-"]')].map((line) => line.getAttribute('data-cy'));
const sent = () => vi.mocked(operatePrinter).mock.calls.map(([, operation]) => operation);
const isDisabled = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name }).disabled;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSlicer).mockResolvedValue(null);
  vi.mocked(operatePrinter).mockResolvedValue({ result: 'done' });
});
afterEach(cleanup);

it('shows the spools with material, colour and what is left, and the way of the loaded one', async () => {
  show();
  await open('Filament');
  const cells = within(screen.getByRole('list', { name: 'AMS 2 Pro' })).getAllByRole('listitem');
  expect(cells.map((cell) => cell.textContent)).toEqual([
    'A1PLABlackLoaded',
    'A2PETGWhite40 % leftLoad',
    'A3PLARedLoad',
  ]);
  expect(loadedBar()).toBe('Loaded nowA1: PLA blackUnload');
  expect(litLines()).toEqual(['printers-line-0']);
});

describe('which screens there are', () => {
  const tabs = () => screen.queryAllByRole('tab').map((tab) => tab.textContent);

  it('keeps all of them while something is printed, with nothing to press', async () => {
    show({ state: 'printing' });
    await open('Filament');
    expect(tabs()).toEqual(['Print', 'Filament', 'Heat', 'Move']);
    expect(isDisabled('Load A2')).toBe(true);
    expect(isDisabled('Edit A2')).toBe(true);
    await open('Move');
    expect(screen.getByText('The axes can be moved again once the printer is ready.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yes, unlock movement' })).toBeNull();
  });

  it.each<[string, Partial<MachineView>, string[]]>([
    ['without the right', { rights: { ...idle.rights, control: false } }, ['Print', 'Filament']],
    ['on a printer that only reports', { controllable: false }, ['Print', 'Filament']],
    ['of a printer with nothing but heaters', { capabilities: ['bed-heat'], materials: [] }, ['Print', 'Heat']],
    ['of a printer that can none of it', { capabilities: ['pause'], materials: [] }, []],
    ['of a printer that does not answer', { online: false }, []],
  ])('leaves out what is not offered %s', async (_when, patch, expected) => {
    show(patch);
    await screen.findByText('Ender');
    expect(tabs()).toEqual(expected);
  });

  it('shows the spools to those who may only watch, without buttons', async () => {
    show({ rights: { ...idle.rights, control: false } });
    await open('Filament');
    expect(loadedBar()).toBe('Loaded nowA1: PLA black');
    expect(screen.queryByRole('button', { name: /Load|Edit|Dry/ })).toBeNull();
  });

  it('keeps the screen in the address, and all of them in the page for one height', async () => {
    const { router } = show();
    await open('Heat');
    expect(router.state.location.search).toBe('?printerScreen=heat');
    expect(document.querySelectorAll('[data-slot="tabs-panel"]')).toHaveLength(4);
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
    await open('Print');
    expect(router.state.location.search).toBe('');
  });
});

describe('the filament screen', () => {
  it('loads by the button of a spool, and a press on the spool itself changes nothing', async () => {
    show();
    await open('Filament');
    fireEvent.click(screen.getByText('A2'));
    expect(loadedBar()).toContain('A1: PLA black');
    await press('Load A2');
    await press('Unload');
    await waitFor(() => expect(sent()).toEqual([{ action: 'load', slot: 1 }, { action: 'unload' }]));
  });

  it('sends once when pressed twice', async () => {
    vi.mocked(operatePrinter).mockReturnValue(new Promise(() => undefined));
    show();
    await open('Filament');
    const load = screen.getByRole('button', { name: 'Load A2' });
    fireEvent.click(load);
    fireEvent.click(load);
    expect(sent()).toHaveLength(1);
  });

  it('shows the steps of a change and takes no other command meanwhile', async () => {
    show({ filament: { operation: { step: 'loading', slot: 1 }, changers: [changer], problem: null } });
    await open('Filament');
    expect(loadedBar()).toBe('Loading A2, PETG whiteHeatingUnloadingLoadingCleaning');
    expect(document.querySelector('[aria-current="step"]')?.textContent).toBe('Loading');
    expect(litLines()).toEqual(['printers-line-1']);
    expect(isDisabled('Load A3')).toBe(true);
    expect(isDisabled('Edit A1')).toBe(true);
    expect(isDisabled('Dry')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Unload' })).toBeNull();
  });

  it.each([
    [{ step: 'heating', slot: null }, 'Unloading A1, PLA blackHeatingCuttingUnloading'],
    [{ step: 'unloading', slot: 1 }, 'Loading A2, PETG whiteHeatingUnloadingLoadingCleaning'],
    [{ step: 'reading', slot: 2 }, 'Reading the spool · A3'],
    [{ step: 'working', slot: 1 }, 'Loading A2, PETG white'],
  ] as const)('says what goes on: %o', async (operation, text) => {
    show({ filament: { operation, changers: [changer], problem: null } });
    await open('Filament');
    expect(loadedBar()).toBe(text);
  });

  it('changes material and colour of a spool', async () => {
    show();
    await open('Filament');
    await press('Edit A2');
    expect(document.activeElement?.textContent).toBe('Edit A2');
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: /^Red/ }));
    expect(screen.getByText('Colour: Red')).toBeTruthy();
    await press('Save');
    await waitFor(() => expect(sent()).toEqual([{ action: 'slot', slot: 1, material: 'PETG', color: '#c12e1f' }]));
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Edit A2'));
  });

  it('takes a material that is typed and not picked', async () => {
    show();
    await open('Filament');
    await press('Edit A2');
    const input = screen.getByRole('combobox', { name: 'Material' });
    fireEvent.change(input, { target: { value: 'abs' } });
    fireEvent.blur(input);
    await press('Save');
    await waitFor(() => expect(sent()).toMatchObject([{ action: 'slot', slot: 1, material: 'ABS' }]));
  });

  it('keeps the other screens hidden when the list of materials closes', async () => {
    show();
    await open('Filament');
    await press('Edit A2');
    const input = screen.getByRole('combobox', { name: 'Material' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'AB' } });
    fireEvent.blur(input);
    const shown = [...document.querySelectorAll('[role="tabpanel"]')].filter(
      (panel) => !panel.className.includes('pr:invisible'),
    );
    expect(shown).toHaveLength(1);
  });

  it('unloads after a change that did not work', async () => {
    const advice = { en: 'Look at the printer.', de: '' };
    show({
      filament: { operation: null, changers: [changer], problem: { code: 'failed', text: null, advice, answers: [] } },
    });
    await open('Filament (Needs help)');
    await press('Unload');
    await waitFor(() => expect(sent()).toEqual([{ action: 'unload' }]));
  });

  it('explains why a spool with a tag cannot be changed, and reads the tag again', async () => {
    show();
    await open('Filament');
    await press('Edit A3');
    expect(screen.getByText(/Read from the tag on the spool/)).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    await press('Read tag again');
    await waitFor(() => expect(sent()).toEqual([{ action: 'rfid', slot: 2 }]));
  });

  it('switches between changers, and marks the one in use', async () => {
    const other = { slot: 4, name: 'B1', type: 'ABS', color: '#c12e1f', loaded: true, changer: 1 };
    show({
      materials: [...idle.materials, other],
      filament: { operation: null, changers: [changer, { ...changer, id: 1 }], problem: null },
    });
    await open('Filament');
    const units = within(screen.getByRole('radiogroup', { name: 'Material changers' })).getAllByRole('radio');
    expect(units.map((unit) => unit.textContent)).toEqual(['AMS ALoaded', 'B1']);
    fireEvent.click(units[1]);
    expect(await screen.findByRole('button', { name: 'Load B1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load A2' })).toBeNull();
    expect(loadedBar()).toContain('A1: PLA black');
  });

  it('dries with what the spools ask for, and stops', async () => {
    const { client } = show();
    await open('Filament');
    await press('Dry');
    expect(screen.getByText('Humidity 37 % · 24 °C')).toBeTruthy();
    const hours = screen.getByRole('textbox', { name: 'Hours' });
    fireEvent.change(hours, { target: { value: '5' } });
    fireEvent.blur(hours);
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

  it('asks what the printer asks, with the answers it understands', async () => {
    const advice = { en: 'Pull out the filament.', de: 'Ziehen Sie das Filament heraus.' };
    show({
      state: 'paused',
      filament: {
        operation: null,
        changers: [],
        problem: {
          code: 'waiting',
          text: { en: 'Print error 07FF-C003', de: 'Druckfehler 07FF-C003' },
          advice,
          answers: ['retry', 'abort'],
        },
      },
    });
    expect(await screen.findByText('Needs help')).toBeTruthy();
    await open('Filament (Needs help)');
    expect(screen.getByRole('alert').textContent).toMatch(/Pull out the filament.*07FF-C003/);
    // Nothing the printer would not understand.
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done, continue' })).toBeNull();
    await press('Try again');
    await waitFor(() => expect(sent()).toEqual([{ action: 'retry' }]));
  });

  it('sends somebody to the printer where only its own screen takes the answer', async () => {
    const problem = { code: 'waiting' as const, text: null, advice: { en: 'Pull it out.', de: '' } };
    show({
      state: 'paused',
      capabilities: idle.capabilities.filter((name) => name !== 'filament-retry'),
      filament: { operation: null, changers: [changer], problem: { ...problem, answers: ['retry'] } },
    });
    await open('Filament (Needs help)');
    expect(screen.getByRole('alert').textContent).toContain('Answer on the screen of the printer.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('lets a paused print wait for a change, and says so', async () => {
    const { client } = show({
      state: 'paused',
      filament: { operation: { step: 'loading', slot: 1 }, changers: [changer], problem: null },
    });
    expect(await screen.findByText(/^The print can go on when/)).toBeTruthy();
    expect(isDisabled('Resume')).toBe(true);
    vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, state: 'paused' });
    await client.invalidateQueries();
    await waitFor(() => expect(isDisabled('Resume')).toBe(false));
  });

  it('says why a changer cannot dry', async () => {
    const blocked = { ...changer, drying: { ...changer.drying, blocked: 'power' as const } };
    show({ filament: { operation: null, changers: [blocked], problem: null } });
    await open('Filament');
    await press('Dry');
    expect(screen.getByText('The changer needs its own power supply for drying.')).toBeTruthy();
    expect(isDisabled('Start drying')).toBe(true);
  });

  it('asks for the material when only a colour was chosen, and goes on at the heading', async () => {
    show({ materials: [{ slot: 1, name: 'A2', type: null, color: null, loaded: true, changer: 0 }] });
    await open('Filament');
    await press('Edit A2');
    expect(document.activeElement?.getAttribute('data-cy')).toBe('printers-subview-title');
    expect(screen.queryByText('Choose a material from the list.')).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /^Red/ }));
    expect(screen.getByText('Choose a material from the list.')).toBeTruthy();
  });

  it('leaves loading to the screen of a printer with two nozzles', async () => {
    show({ capabilities: idle.capabilities.filter((name) => name !== 'load') });
    await open('Filament');
    expect(loadedBar()).toMatch(/A1: PLA black.*on its own screen/);
    expect(screen.queryByRole('button', { name: /^(Load|Unload)/ })).toBeNull();
    expect(isDisabled('Edit A2')).toBe(false);
  });

  it('loads and unloads where the printer does not say what is loaded', async () => {
    show({ capabilities: ['load'], materials: [] });
    await open('Filament');
    expect(loadedBar()).toContain('does not say what is loaded');
    await press('Load');
    await press('Unload');
    await waitFor(() => expect(sent()).toEqual([{ action: 'load' }, { action: 'unload' }]));
  });

  it('tells how to do it by hand where the printer has no command for it', async () => {
    show({ capabilities: ['extrude', 'nozzle-heat'], materials: [] });
    await open('Filament');
    expect(screen.getByText(/push the filament into the print head/)).toBeTruthy();
    await press('Heat and push filament');
    expect(await screen.findByRole('button', { name: 'Push 10 mm of filament' })).toBeTruthy();
  });

  it('shows a refusal', async () => {
    vi.mocked(operatePrinter).mockRejectedValue(
      new PrintersApiError('no', 409, 'busy', undefined, { en: 'The printer is busy.' }),
    );
    show();
    await open('Filament');
    await press('Load A2');
    expect(await screen.findByText('The printer is busy.')).toBeTruthy();
  });
});

describe('the heat screen', () => {
  it('heats by preset, by step and by number within the limits of the printer', async () => {
    show({ maxTemperatures: { nozzle: 240, bed: null } });
    await open('Heat');
    await press('PLA 220/60 °C');
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(isDisabled('ABS 250/90 °C')).toBe(true);
    // From off to the lowest temperature, and on from there; quick presses are one command.
    await press('Nozzle warmer');
    await press('Nozzle warmer');
    await waitFor(() => expect(sent()).toHaveLength(3));
    const bed = screen.getByRole('textbox', { name: 'Bed, target in °C' });
    // Most likely a slip: nothing is sent, and nothing is made of it.
    fireEvent.change(bed, { target: { value: '300' } });
    fireEvent.blur(bed);
    expect(await screen.findByText(/110/)).toBeTruthy();
    expect(sent()).toHaveLength(3);
    fireEvent.change(bed, { target: { value: '100' } });
    fireEvent.blur(bed);
    await waitFor(() => expect(sent()).toHaveLength(4));
    await press('Off');
    await waitFor(() => expect(sent()).toHaveLength(6));
    expect(sent().slice(2)).toEqual([
      { action: 'temperature', heater: 'nozzle', celsius: 155 },
      { action: 'temperature', heater: 'bed', celsius: 100 },
      { action: 'temperature', heater: 'nozzle', celsius: 0 },
      { action: 'temperature', heater: 'bed', celsius: 0 },
    ]);
  });

  it('stays off when it is switched off while an earlier press is on its way', async () => {
    let answer: ((value: { result: 'done' }) => void) | undefined;
    vi.mocked(operatePrinter).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    show();
    await open('Heat');
    await press('Bed warmer');
    await waitFor(() => expect(sent()).toHaveLength(1));
    await press('Nozzle warmer');
    await press('Off');
    answer?.({ result: 'done' });
    await waitFor(() => expect(sent()).toHaveLength(3));
    // Longer than a step waits for the next one.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(sent().slice(1)).toEqual([
      { action: 'temperature', heater: 'nozzle', celsius: 0 },
      { action: 'temperature', heater: 'bed', celsius: 0 },
    ]);
  });

  it('pushes filament only through a hot nozzle', async () => {
    const { client } = show();
    await open('Heat');
    expect(screen.getByText('Heat the nozzle to at least 170 °C first.')).toBeTruthy();
    expect(isDisabled('Push 10 mm of filament')).toBe(true);
    const temperatures = { nozzle: 215, nozzleTarget: 220, bed: 23, bedTarget: 0, chamber: null };
    vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, temperatures });
    await client.invalidateQueries();
    await waitFor(() => expect(isDisabled('Pull 50 mm of filament back')).toBe(false));
    await press('Pull 50 mm of filament back');
    await waitFor(() => expect(sent()).toEqual([{ action: 'extrude', millimetres: -50 }]));
  });

  it('tells which preset is set, and that nothing is pushed while filament is dried', async () => {
    const temperatures = { nozzle: 218, nozzleTarget: 220, bed: 60, bedTarget: 60, chamber: null };
    const drying = { ...changer, drying: { ...changer.drying, active: true, minutesLeft: 90 } };
    show({ temperatures, filament: { operation: null, changers: [drying], problem: null } });
    await open('Heat');
    const isPressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
    expect([isPressed('PLA 220/60 °C'), isPressed('Off')]).toEqual(['true', 'false']);
    expect(screen.getByText('Filament can be pushed again after drying.')).toBeTruthy();
    expect(isDisabled('Push 10 mm of filament')).toBe(true);
  });

  it('heats only when the printer does not set the nozzle itself', async () => {
    show({ filament: { operation: { step: 'loading', slot: 1 }, changers: [], problem: null } });
    await open('Heat');
    expect(isDisabled('Off')).toBe(true);
    expect(isDisabled('Nozzle warmer')).toBe(true);
    expect(screen.getByText(/^The filament is being changed/)).toBeTruthy();
  });
});

describe('the move screen', () => {
  const isOff = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-disabled') === 'true';

  it('moves only after somebody said that the build space is clear', async () => {
    const { client } = show();
    await open('Move');
    expect(isOff('Home all axes')).toBe(true);
    await press('Head left, 1 mm');
    await press('Yes, unlock movement');
    await press('Head left, 1 mm');
    await waitFor(() => expect(sent()).toEqual([{ action: 'move', axis: 'x', millimetres: -1 }]));
    await waitFor(() => expect(isOff('Head back, 10 mm')).toBe(false));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Head back, 10 mm' }), { key: 'Enter' });
    await waitFor(() => expect(isDisabled('Bed down, 10 mm')).toBe(false));
    await press('Bed down, 10 mm');
    await waitFor(() =>
      expect(sent().slice(1)).toEqual([
        { action: 'move', axis: 'y', millimetres: 10 },
        { action: 'move', axis: 'z', millimetres: 10 },
      ]),
    );
    // Whoever printed meanwhile may have left something in there.
    vi.mocked(fetchMachineView).mockResolvedValue({ ...idle, state: 'printing' });
    await client.invalidateQueries();
    await screen.findByText('The axes can be moved again once the printer is ready.');
    vi.mocked(fetchMachineView).mockResolvedValue(idle);
    await client.invalidateQueries();
    expect(await screen.findByText('Is the build space clear?')).toBeTruthy();
  });

  it('keeps the button that was pressed while the printer moves, and takes no second press', async () => {
    vi.mocked(operatePrinter).mockReturnValue(new Promise(() => undefined));
    show();
    await open('Move');
    await press('Yes, unlock movement');
    await press('Bed down, 10 mm');
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(isDisabled('Bed up, 1 mm')).toBe(false);
    await press('Bed up, 1 mm');
    await press('Bed down, 10 mm');
    expect(sent()).toHaveLength(1);
  });

  it('calls a printer that homes busy, and not changing filament', async () => {
    show({ filament: { operation: { step: 'homing', slot: null }, changers: [changer], problem: null } });
    await open('Heat');
    expect(screen.getAllByText('The printer is busy. Wait a moment.').length).toBeGreaterThan(0);
    expect(screen.queryByText(/^The filament is being changed/)).toBeNull();
  });

  it('locks again when another screen is opened', async () => {
    show();
    await open('Move');
    await press('Yes, unlock movement');
    await open('Heat');
    await open('Move');
    expect(screen.getByText('Is the build space clear?')).toBeTruthy();
    expect(isOff('Home all axes')).toBe(true);
  });

  it('asks for the start position first and names the bed where the bed moves', async () => {
    show({ homed: false, bedAxis: 'y' });
    await open('Move');
    await press('Yes, unlock movement');
    expect(screen.getByText(/^Home the printer first/)).toBeTruthy();
    expect(isOff('Bed forward, 1 mm')).toBe(true);
    expect(isDisabled('Head up, 1 mm')).toBe(true);
    await press('Home all axes');
    await waitFor(() => expect(sent()).toEqual([{ action: 'home' }]));
  });

  it('does not move over a paused print, but heats', async () => {
    show({ state: 'paused' });
    await open('Move');
    expect(screen.getByText('The axes cannot be moved while a print is paused.')).toBeTruthy();
    await open('Heat');
    expect(isDisabled('PLA 220/60 °C')).toBe(false);
  });
});
