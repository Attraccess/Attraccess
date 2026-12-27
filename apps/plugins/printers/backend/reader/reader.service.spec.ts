import { Readable } from 'node:stream';
import type { ReaderUiActionContext, ReaderUiContext } from '@attraccess/plugins-backend-sdk';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import { failureText } from '../control/failure';
import { PrinterReader } from './reader.service';

const CAPABILITIES = { protocol: 2, pluginUi: 2, screens: true, details: false } as never;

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

  it('shows the temperatures only with a session or to managers, as the web does', async () => {
    device.printing('a.gcode', {
      progress: 40,
      temperatures: { nozzle: 215, nozzleTarget: 215, bed: 60, bedTarget: 60, chamber: null },
    });
    await rig.settle(id);
    const before = flat(await press('main'));
    expect(before).toContain('40 %');
    expect(before).not.toContain('215');
    rig.host.managers.add(9);
    expect(flat(await press('main', {}, 9))).toContain('215');
    rig.startSession(7);
    expect(flat(await press('main'))).toContain('215');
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

  it('answers in time when the printer is slow and reports the outcome later', async () => {
    rig.startSession(7);
    device.printing('a.gcode');
    await rig.settle(id);
    reader.answerBudgetMs = 1;
    const command = jest.spyOn(rig.control, 'command').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(flat(await press('pause'))).toContain('gesendet');
    await new Promise((resolve) => setTimeout(resolve, 40));
    command.mockRestore();
    await rig.control.command(actor(7), await rig.admin.require(id), 'pause');
    await rig.addPrinter('other.local', 2);
    expect(flat(await press('main', { resourceId: 2 }))).not.toContain('Erledigt');
    expect(flat(await press('main'))).toContain('Erledigt');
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
    await rig.admin.settings(actor(1), id, { membersControl: false, membersUpload: false, membersCamera: false });
    expect(flat(await press('main'))).toContain('nur Verantwortliche');
    await rig.admin.settings(actor(1), id, { membersControl: true, membersUpload: true });
    device.report({ controllable: false });
    expect(flat(await press('main'))).toContain('nur beobachtet');
    device.report({ controllable: true });
    rig.startSession(7);
    const pendingStart = { userId: 7, usageId: 107, fileName: 'a', fileMg: null, at: rig.now.toISOString() };
    await rig.store.tables.printers.update({ id }, { pendingStart });
    const main = flat(await press('main'));
    expect(main).toContain('gesendet');
    expect(main).not.toContain('"id":"files"');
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
});
