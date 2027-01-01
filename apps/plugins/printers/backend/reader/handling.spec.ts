import { Readable } from 'node:stream';
import {
  READER_UI_LIMITS,
  READER_UI_SCREEN_LIMITS,
  type ReaderUiActionContext,
  type ReaderUiButtonNode,
  type ReaderUiNode,
  type ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';
import { COMMON_COLORS, FILAMENTS } from '../../shared/filament/filaments';
import { failureText, PrinterFailure } from '../control/failure';
import { EXTERNAL_SPOOL_SLOT, type Capability, type MaterialSlot, type PrinterSnapshot } from '../drivers/contract';
import { PrinterRig } from '../testing/rig.test-utils';
import { PrinterReader } from './reader.service';
import { failureLine } from './texts';

const MEMBER = 7;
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

const slot = (number: number, patch: Partial<MaterialSlot> = {}): MaterialSlot => ({
  slot: number,
  name: `Slot ${number + 1}`,
  type: 'PLA',
  color: '#000000',
  loaded: true,
  changer: 0,
  ...patch,
});

const SLOTS = [
  slot(0, { active: true }),
  slot(1, { type: 'PETG', color: '#ffffff' }),
  slot(2, { identified: true, remainingPercent: 40, drying: { temperature: 65, hours: 12 } }),
  slot(3, { type: null, color: null, loaded: false }),
  slot(EXTERNAL_SPOOL_SLOT, { name: 'External spool', changer: null, loaded: false, type: null, color: null }),
];

const changer = (active: boolean) => ({
  id: 0,
  name: 'AMS 2 Pro',
  humidityPercent: 37,
  temperature: 24,
  drying: { active, minutesLeft: active ? 200 : null, maxTemperature: 65, blocked: null },
});

const isButton = (node: ReaderUiNode): node is ReaderUiButtonNode => node.t === 'button';

function nodesOf(node: ReaderUiNode, depth = 1): { node: ReaderUiNode; depth: number }[] {
  const children = 'c' in node ? (node.c ?? []) : [];
  return [{ node, depth }, ...children.flatMap((child) => nodesOf(child, depth + 1))];
}

/** What the host and the firmware refuse or cut off. */
function checkLimits({ title, body, actions = [] }: ReaderUiScreen): void {
  const nodes = nodesOf(body);
  expect(nodes.length + actions.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxNodes);
  expect(actions.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxActions);
  expect(Math.max(...nodes.map(({ depth }) => depth))).toBeLessThanOrEqual(READER_UI_LIMITS.maxDepth);
  expect(title.length).toBeLessThanOrEqual(READER_UI_SCREEN_LIMITS.maxTitleChars);
  for (const button of [...nodes.map(({ node }) => node), ...actions].filter(isButton)) {
    expect(button.id).toMatch(READER_UI_LIMITS.idPattern);
    expect(button.text.length).toBeLessThan(READER_UI_SCREEN_LIMITS.maxButtonChars);
    expect(button.value ?? 0).toBeGreaterThanOrEqual(0);
  }
  const all = JSON.stringify({ title, body, actions });
  expect(Buffer.byteLength(all)).toBeLessThan(READER_UI_LIMITS.maxPayloadBytes);
  expect([...all].every((sign) => sign.charCodeAt(0) < 256)).toBe(true);
}

describe.each(['en', 'de'] as const)('filament, movement and heat at the reader (%s)', (language) => {
  let rig: PrinterRig;
  let reader: PrinterReader;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];
  let id: number;
  let screen: ReaderUiScreen | undefined;

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    reader = new PrinterReader(rig.context, rig.store, rig.connections, rig.control, rig.files, () => rig.now);
    screen = undefined;
    rig.startSession(MEMBER);
    device.report({
      capabilities: new Set([...device.snapshot.capabilities, 'start', 'upload', 'materials', ...HANDLING]),
      materials: SLOTS,
      filament: { operation: null, changers: [changer(false)], problem: null },
      temperatures: { nozzle: 24, nozzleTarget: 0, bed: 23, bedTarget: 0, chamber: null },
      homed: false,
      bedAxis: 'z',
    });
  });
  afterEach(() => rig.stop());

  /** Presses a button like the reader does, with what the host kept of the open screen. */
  const press = async (actionId: string, value?: number, userId = MEMBER): Promise<string> => {
    const answer = await reader.action({
      resourceId: 1,
      readerId: 3,
      language,
      userId,
      actionId,
      value,
      screen: screen && { key: screen.key, state: screen.state },
    } as unknown as ReaderUiActionContext);
    if (!('screen' in answer)) throw new Error('closed');
    screen = answer.screen;
    checkLimits(screen);
    return JSON.stringify(screen);
  };
  const buttons = () =>
    screen ? [...nodesOf(screen.body).map(({ node }) => node), ...(screen.actions ?? [])].filter(isButton) : [];
  const button = (name: string, value?: number) =>
    buttons().find((item) => item.id === name && (value === undefined || item.value === value));
  const report = (patch: Partial<PrinterSnapshot>) => device.report(patch);
  const said = (en: string, de: string) => (language === 'de' ? de : en);

  it('offers both only while nothing prints, and only to people who may control the printer', async () => {
    await press('main');
    expect([button('filament'), button('machine')]).toEqual([expect.anything(), expect.anything()]);
    report({ state: 'printing' });
    await rig.settle(id);
    await press('main');
    expect([button('filament'), button('machine')]).toEqual([undefined, undefined]);
    expect(await press('filament')).toContain(failureText('busy')[language]);
    report({ state: 'finished' });
    await rig.settle(id);
    rig.host.sessions = [];
    await press('main');
    expect(button('filament')).toBeUndefined();
    expect(await press('filament')).toContain(failureText('no_session')[language]);
  });

  it('offers nothing a printer cannot do', async () => {
    report({ capabilities: new Set(['pause', 'cancel', 'extrude']), materials: [] });
    await press('main');
    expect(button('filament')).toBeUndefined();
    await press('machine');
    expect(buttons().map((item) => item.id)).toEqual(['extrude']);
  });

  it('loads the chosen slot and shows how it goes', async () => {
    const list = await press('filament');
    expect(list).toContain(`Slot 1: PLA, ${said('Black', 'Schwarz')}`);
    expect(button('slot', 0)?.selected).toBe(true);
    await press('slot', 1);
    expect(button('unload')).toBeUndefined();
    device.result = { outcome: 'sent' };
    expect(await press('load')).toContain(said('working on it', 'führt es aus'));
    expect(device.commands).toEqual([{ type: 'load', slot: 1 }]);
    report({ filament: { operation: { step: 'heating', slot: 1 }, changers: [], problem: null } });
    expect(await press('refresh')).toContain(said('Heating · Slot 2', 'Heizt auf · Slot 2'));
    expect(button('refresh')).toBeDefined();
    report({ filament: { operation: null, changers: [], problem: null } });
    await press('refresh');
    expect(button('refresh')).toBeUndefined();
  });

  it('pages through the slots and comes back to the page', async () => {
    await press('filament');
    expect(button('slot', EXTERNAL_SPOOL_SLOT)).toBeUndefined();
    await press('slots', 1);
    expect(button('slot', EXTERNAL_SPOOL_SLOT)?.text).toContain(said('External spool', 'Externe Spule'));
    await press('slot', EXTERNAL_SPOOL_SLOT);
    await press('_back');
    expect(screen?.state).toEqual(expect.objectContaining({ page: 1 }));
    await press('_back');
    expect(screen?.key).toBe('main');
  });

  it('changes material and colour, but not of a spool the printer knows', async () => {
    await press('filament');
    await press('slot', 1);
    await press('materials', 0);
    await press('materials', 1);
    const asa = FILAMENTS.findIndex(({ name }) => name === 'ASA');
    await press('material', asa);
    expect(screen?.key).toBe('slot');
    await press('colors');
    await press(
      'color',
      COMMON_COLORS.findIndex(({ key }) => key === 'red'),
    );
    expect(device.commands).toEqual([
      { type: 'slot', slot: 1, material: 'ASA', color: '#ffffff' },
      { type: 'slot', slot: 1, material: 'PETG', color: '#c12e1f' },
    ]);
    await press('filament');
    await press('slot', 2);
    expect([button('materials'), button('colors')]).toEqual([undefined, undefined]);
    expect(await press('material', 0)).toContain(failureText('spool_identified')[language]);
    await press('rfid');
    expect(device.commands.at(-1)).toEqual({ type: 'rfid', slot: 2 });
  });

  it('dries with what the spools ask for and stops', async () => {
    await press('filament');
    expect(await press('dryer', 0)).toContain('37 %');
    await press('dry');
    expect(device.commands).toEqual([{ type: 'dry', changer: 0, temperature: 65, hours: 12 }]);
    report({ filament: { operation: null, changers: [changer(true)], problem: null } });
    expect(await press('refresh')).toContain('3 h 20 min');
    await press('dry-stop');
    expect(device.commands.at(-1)).toEqual({ type: 'dry-stop', changer: 0 });
  });

  it('says on the first screen that the printer needs help, and starts nothing meanwhile', async () => {
    const problem = {
      code: 'waiting' as const,
      text: { en: 'Print error 0700-FFFF', de: 'Druckfehler 0700-FFFF' },
      answers: ['retry' as const, 'abort' as const],
    };
    report({ state: 'idle', filament: { operation: null, changers: [], problem } });
    expect(await press('main')).toContain(said('Needs help', 'Braucht Hilfe'));
    expect(button('files')).toBeUndefined();
    expect(await press('filament')).toContain(said('Print error 0700-FFFF', 'Druckfehler 0700-FFFF'));
  });

  it('says what the printer waits for and answers it', async () => {
    const advice = { en: 'Look at the nozzle.', de: 'Sehen Sie auf die Düse.' };
    const answers = ['retry', 'done', 'abort'] as const;
    report({
      state: 'paused',
      filament: {
        operation: null,
        changers: [],
        problem: { code: 'waiting', text: { en: '07FF-8007', de: '07FF-8007' }, advice, answers },
      },
    });
    await rig.settle(id);
    expect(await press('filament')).toContain(advice[language]);
    await press('retry');
    await press('done');
    await press('abort');
    expect(device.commands).toEqual([{ type: 'retry' }, { type: 'done' }, { type: 'abort' }]);
  });

  it('heats by preset and in steps, also when tapped faster than the printer reports', async () => {
    await press('machine');
    await press('heat');
    expect(button('heat-nozzle', 0)?.disabled).toBe(true);
    await press('preset', 0);
    await press('heat-nozzle', 1);
    await press('heat-nozzle', 1);
    await press('heat-bed', 0);
    await press('preset', 3);
    await press('heat-bed', 1);
    expect(device.commands.map((command) => 'celsius' in command && command.celsius)).toEqual([
      220, 60, 225, 230, 55, 0, 0, 30,
    ]);
    // A refresh shows what the printer says.
    expect(await press('refresh')).toContain(said('target off', 'Ziel aus'));
  });

  it('pushes filament only through a hot nozzle', async () => {
    await press('machine');
    expect(await press('extrude')).toContain(failureText('nozzle_cold', { min: 170 })[language]);
    expect(button('push')?.disabled).toBe(true);
    report({ temperatures: { nozzle: 220, nozzleTarget: 220, bed: 23, bedTarget: 0, chamber: null } });
    await press('amount', 50);
    await press('push');
    await press('pull');
    expect(device.commands).toEqual([
      { type: 'extrude', millimetres: 50 },
      { type: 'extrude', millimetres: -50 },
    ]);
  });

  it('moves only after somebody looked, and asks again on the next visit', async () => {
    await press('machine');
    await press('move');
    await press('home');
    expect(device.commands).toEqual([]);
    expect(await press('clear')).toContain(failureText('not_homed')[language]);
    expect(button('move-x', 1)?.disabled).toBe(true);
    await press('home');
    report({ homed: true });
    await press('refresh');
    await press('step', 50);
    expect(button('move-z', 1)?.disabled).toBe(true);
    expect(button('move-z', 1)?.text).toBe(said('Bed down', 'Bett nach unten'));
    await press('move-x', 0);
    await press('step', 10);
    await press('move-z', 1);
    expect(device.commands).toEqual([
      { type: 'home' },
      { type: 'move', axis: 'x', millimetres: -50 },
      { type: 'move', axis: 'z', millimetres: 10 },
    ]);
    await press('_back');
    await press('move');
    expect(button('clear')).toBeDefined();
    await press('move-x', 1);
    expect(device.commands).toHaveLength(3);
  });

  it('shows a refusal on the same screen', async () => {
    await press('filament');
    await press('slot', 1);
    device.result = { outcome: 'refused' };
    expect(await press('rfid')).toContain(failureLine(new PrinterFailure('rejected'), language));
    expect(screen?.key).toBe('slot');
  });

  it('asks for the slot per colour when it is not clear', async () => {
    const lines = [
      '; filament_type = PLA;PLA',
      '; filament_colour = #C12E1F;#0A2989',
      '; filament used [g] = 2, 3',
      '; filament used [mm] = 700, 900',
    ];
    const printer = await rig.admin.require(id);
    const file = await rig.files.save(printer, MEMBER, 'two.gcode', Readable.from([Buffer.from(lines.join('\n'))]));
    await press('files');
    expect(await press('file', file.id)).toContain(said('Red', 'Rot'));
    expect(screen?.key).toBe('pick');
    await press('pick', 1);
    expect(screen?.title).toContain('2');
    await press('pick', 0);
    expect(screen?.key).toBe('file');
    await press('bed');
    await press('start');
    expect(device.commands).toEqual([expect.objectContaining({ type: 'start', materialMapping: [1, 0] })]);
  });
});
