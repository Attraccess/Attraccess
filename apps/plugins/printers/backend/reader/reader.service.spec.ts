import { Readable } from 'node:stream';
import {
  READER_UI_LIMITS,
  READER_UI_SCREEN_LIMITS,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
  type ReaderUiButtonNode,
  type ReaderUiContext,
  type ReaderUiNode,
  type ReaderUiScreen,
} from '@attraccess/plugins-backend-sdk';
import { failureText, PrinterFailure } from '../control/failure';
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot } from '../drivers/contract';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import { PrinterReader } from './reader.service';
import { failureLine } from './texts';

const CAPABILITIES = { input: { touch: true }, screens: { version: 2 } } as never;

const isButton = (node: ReaderUiNode): node is ReaderUiButtonNode => node.t === 'button';

function nodesOf(node: ReaderUiNode, depth = 1): { node: ReaderUiNode; depth: number }[] {
  const children = 'c' in node ? (node.c ?? []) : [];
  return [{ node, depth }, ...children.flatMap((child) => nodesOf(child, depth + 1))];
}

/** The screen, after a look at what the host and the firmware refuse or cut off. */
function checked(answer: ReaderUiActionResult): ReaderUiScreen {
  if (!('screen' in answer)) throw new Error('closed');
  const { screen } = answer;
  const { title, body, actions = [] } = screen;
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
  return screen;
}

describe('the printer at a reader', () => {
  let rig: PrinterRig;
  let reader: PrinterReader;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    reader = new PrinterReader(rig.context, rig.store, rig.connections, rig.control, rig.files, () => rig.now);
    reader.onModuleInit();
    device.report({});
  });
  afterEach(async () => {
    reader.onModuleDestroy();
    await rig.stop();
  });

  const context = (patch: Partial<ReaderUiContext> = {}): ReaderUiContext =>
    ({
      resourceId: 1,
      readerId: 3,
      language: 'de',
      capabilities: CAPABILITIES,
      sessionActive: false,
      ...patch,
    }) as never;
  const press = async (actionId: string, extra: Record<string, unknown> = {}, userId = 7) =>
    reader.action({ ...context(), userId, actionId, ...extra } as unknown as ReaderUiActionContext);
  const flat = (value: unknown) => JSON.stringify(value);

  it('shows progress to everybody but no file or person', async () => {
    device.printing('secret.gcode', { progress: 40, remainingSeconds: 600 });
    const shown = flat(await reader.slots(context()));
    expect(shown).toContain('40 %');
    expect(shown).not.toContain('secret');
  });

  it('shows the temperatures only with a session', async () => {
    device.report({
      capabilities: new Set([...device.snapshot.capabilities, 'nozzle-heat']),
      temperatures: { nozzle: 217, nozzleTarget: 215, bed: 60, bedTarget: 60, chamber: null },
    });
    const heat = async (userId: number) =>
      flat(await press('tab-heat', { screen: { key: 'tile-print', state: {} } }, userId));
    expect(await heat(7)).not.toContain('217');
    rig.host.managers.add(9);
    for (const userId of [7, 9]) {
      rig.startSession(userId);
      expect(await heat(userId)).toContain('217');
    }
  });

  it('asks before cancelling and needs the session', async () => {
    device.printing('a.gcode', { progress: 40 });
    await rig.settle(id);
    expect(flat(await press('cancel'))).toContain('Sitzung');
    expect(device.commands).toEqual([]);
    rig.startSession(7);
    expect(flat(await press('ask-cancel'))).toContain('cancel');
    expect(device.commands).toEqual([]);
    await press('cancel');
    expect(device.commands).toEqual([{ type: 'cancel' }]);
  });

  it('starts an own file only after "bed is empty", and never offers the files of others', async () => {
    rig.startSession(7);
    rig.startSession(8);
    const printer = await rig.admin.require(id);
    const content = () => Readable.from([Buffer.from('; filament used [g] = 2\n')]);
    const mine = await rig.files.save(printer, 7, 'mine.gcode', content());
    await rig.files.save(printer, 8, 'theirs.gcode', content());
    const list = flat(await press('files'));
    expect(list).toContain('mine.gcode');
    expect(list).not.toContain('theirs.gcode');

    await press('start', { screen: { key: 'file', state: { fileId: mine.id } } });
    expect(device.commands).toEqual([]);
    await press('start', { screen: { key: 'file', state: { fileId: mine.id, bed: true } } });
    expect(device.commands).toEqual([expect.objectContaining({ type: 'start' })]);
  });

  const save = async (userId: number) =>
    rig.files.save(
      await rig.admin.require(id),
      userId,
      `${userId}.gcode`,
      Readable.from([Buffer.from('; filament used [g] = 2\n')]),
    );
  /** What the reader shows for the file and for "start" with its id, and what reached the printer. */
  const tryToStart = async (fileId: number) => [
    flat(await press('file', { value: fileId })),
    flat(await press('start', { screen: { key: 'file', state: { fileId, bed: true } } })),
  ];

  it('neither lists nor starts a result that is outdated, also not by its id', async () => {
    rig.startSession(7);
    const mine = await save(7);
    // A result of the slicer whose file is gone is outdated.
    await rig.store.tables.files.update({ id: mine.id }, { projectId: 999 });
    expect(flat(await press('files'))).not.toContain('7.gcode');
    for (const shown of await tryToStart(mine.id)) expect(shown).toContain(failureText('file_outdated').de);
    expect(device.uploads).toEqual([]);
    expect(device.commands).toEqual([]);
  });

  it.each([
    ['a member', false],
    ['a manager', true],
  ])('does not start somebody else’s file by its id for %s', async (_who, manages) => {
    if (manages) rig.host.managers.add(7);
    rig.startSession(7);
    const theirs = await save(8);
    for (const shown of await tryToStart(theirs.id)) expect(shown).toContain(failureText('file_missing').de);
    expect(device.uploads).toEqual([]);
    expect(device.commands).toEqual([]);
  });

  it('answers in time when the printer is slow, and tells a failure later, at the same printer', async () => {
    rig.startSession(7);
    device.printing('a.gcode');
    await rig.settle(id);
    reader.late.budgetMs = 1;
    const command = jest.spyOn(rig.control, 'command').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      throw new PrinterFailure('rejected');
    });
    const refused = failureLine(new PrinterFailure('rejected'), 'de');
    expect(flat(await press('pause'))).not.toContain(refused);
    await new Promise((resolve) => setTimeout(resolve, 40));
    command.mockRestore();
    await rig.addPrinter('other.local', 2);
    expect(flat(await press('main', { resourceId: 2 }))).not.toContain(refused);
    expect(flat(await press('main'))).toContain(refused);
    expect(flat(await press('main'))).not.toContain(refused);
  });

  it('tells the reader about the last change of a quick burst too', async () => {
    const invalidate = jest.spyOn(rig.context.readerUi as { invalidate: () => void }, 'invalidate');
    reader.invalidateMs = 20;
    device.printing('a.gcode', { progress: 60 });
    await rig.settle(id);
    invalidate.mockClear();
    device.report({ progress: 61 });
    await rig.settle(id);
    device.report({ progress: 70 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(invalidate).toHaveBeenCalled();
  });

  it('offers no start while the printer is unreachable', async () => {
    rig.startSession(7);
    expect(flat(await press('main'))).toContain('"id":"files"');
    device.cutOff();
    expect(flat(await press('main'))).not.toContain('"id":"files"');
  });

  it('says why nothing can be done, and when a file is on its way', async () => {
    rig.host.starters.set(1, new Set([7]));
    expect(flat(await press('main'))).toContain('Starten Sie eine Sitzung');
    rig.startSession(7);
    await rig.admin.settings(actor(1), id, { membersControl: false, membersUpload: false, membersCamera: false });
    expect(flat(await press('main'))).toContain('nur Verantwortliche');
    await rig.admin.settings(actor(1), id, { membersControl: true, membersUpload: true });
    device.report({ controllable: false });
    expect(flat(await press('main'))).toContain('nur beobachtet');
    device.report({ controllable: true });
    const pendingStart = { userId: 7, usageId: 107, fileName: 'a', fileMg: null, at: rig.now.toISOString() };
    await rig.store.tables.printers.update({ id }, { pendingStart });
    const main = flat(await press('main'));
    expect(main).toContain('gesendet');
    expect(main).toContain('"id":"files","disabled":true');
  });

  it('sends the same contribution within a minute and names a pause in the list', async () => {
    device.printing('a.gcode', { state: 'paused', progress: 62 });
    const first = flat(await reader.slots(context()));
    expect(first).toContain('Pausiert · 62 %');
    rig.passes(20);
    expect(flat(await reader.slots(context()))).toBe(first);
  });

  it('keeps the page of the file list when going back and shows details only for own files', async () => {
    rig.startSession(7);
    const printer = await rig.admin.require(id);
    const content = () => Readable.from([Buffer.from('; filament used [g] = 2\n')]);
    for (let i = 0; i < 6; i++) await rig.files.save(printer, 7, `file${i}.gcode`, content());
    expect(flat(await press('page', { value: 1 }))).toContain('file0.gcode');
    const [{ file: first }] = await rig.files.list(printer, 7);
    const details = await press('file', { value: first.id, screen: { key: 'files', state: { page: 1 } } });
    expect(flat(details)).toContain('"page":1');
    const confirmed = await press('bed', { screen: { key: 'file', state: { fileId: first.id, page: 1 } } });
    expect(flat(confirmed)).toContain('"bed":true');
    const back = await press('_back', { screen: { key: 'file', state: { fileId: first.id, page: 1 } } });
    expect(flat(back)).toContain('"page":1');
  });

  it.each([
    ['en', 'PLA, Red', 'External spool', 'PLA, White'],
    ['de', 'PLA, Rot', 'Externe Spule', 'PLA, Weiß'],
  ])('asks for the slot per colour when it is not clear (%s)', async (language, wanted, external, white) => {
    const slot = (number: number, patch: Partial<MaterialSlot> = {}): MaterialSlot => ({
      slot: number,
      name: `Slot ${number + 1}`,
      type: 'PLA',
      color: '#ffffff',
      loaded: true,
      changer: 0,
      ...patch,
    });
    rig.startSession(7);
    device.report({
      capabilities: new Set([...device.snapshot.capabilities, 'materials']),
      materials: [
        ...[0, 1, 2, 3].map((number) => slot(number)),
        slot(EXTERNAL_SPOOL_SLOT, { name: 'External spool', changer: null, type: null, color: null }),
      ],
    });
    const lines = [
      '; filament_type = PLA;PLA',
      '; filament_colour = #C12E1F;#0A2989',
      '; filament used [g] = 2, 3',
      '; filament used [mm] = 700, 900',
    ];
    const printer = await rig.admin.require(id);
    const file = await rig.files.save(printer, 7, 'two.gcode', Readable.from([Buffer.from(lines.join('\n'))]));
    /** Presses a button like the reader does, with what the host kept of the open screen. */
    const next = async (actionId: string, value?: number, open?: ReaderUiScreen) =>
      checked(await press(actionId, { language, value, screen: open && { key: open.key, state: open.state } }));
    const first = await next('file', file.id, await next('files'));
    expect(first.key).toBe('pick');
    expect(flat(first)).toContain(wanted);
    expect(flat(first)).toContain(`Slot 2: ${white}`);
    expect(flat(first)).not.toContain(external);
    expect(flat(await next('pick-page', 1, first))).toContain(external);
    const second = await next('pick', 1, first);
    expect([second.key, second.title]).toEqual(['pick', expect.stringContaining('2')]);
    // The rest of the print comes from the changer as well.
    expect(flat(await next('pick-page', 1, second))).not.toContain(external);
    const bed = await next('pick', 0, second);
    expect(bed.key).toBe('file');
    await next('start', undefined, await next('bed', undefined, bed));
    expect(device.commands).toEqual([expect.objectContaining({ type: 'start', materialMapping: [1, 0] })]);
  });

  it('asks before the print is cancelled, and tells why a file cannot be chosen, within what a reader shows', async () => {
    const cancel = checked(await press('ask-cancel'));
    expect(cancel.actions?.map((action) => action.id)).toEqual(['main', 'cancel']);
    const refused = checked(await press('files'));
    expect([refused.key, flat(refused)]).toEqual(['message', expect.stringContaining(failureText('no_session').de)]);
  });
});
