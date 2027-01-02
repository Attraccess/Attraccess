import { Readable } from 'node:stream';
import { PENDING_START_MS } from '../constants';
import { PrinterError, type MaterialSlot } from '../drivers/contract';
import { actor, PrinterRig } from '../testing/rig.test-utils';
import type { FileRow, PendingStart } from '../storage';
import { PrinterFailure } from './failure';
import { startState } from './starting';

const USER = 7;

describe('starting a file', () => {
  let rig: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];
  let file: FileRow;
  /** Lets the file arrive at the printer; until then it travels. */
  let arrive: (error?: Error) => void;
  /** Uploads that have begun with `slowUpload`. */
  let sends = 0;

  beforeEach(async () => {
    sends = 0;
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    device.report({});
    rig.startSession(USER);
    file = await rig.files.save(await printer(), USER, 'Würfel.gcode', Readable.from([Buffer.from('G1 X0\n')]));
  });
  afterEach(async () => {
    jest.useRealTimers();
    await rig.stop();
  });

  const printer = () => rig.admin.require(id);
  const pending = async () => (await printer()).pendingStart as PendingStart | null;
  const slowUpload = () => {
    const connection = rig.connections.connection(id);
    if (!connection) throw new Error('no connection');
    return jest.spyOn(connection, 'uploadFile').mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          sends += 1;
          arrive = (error) => (error ? reject(error) : resolve('/files/Wurfel.gcode'));
        }),
    );
  };
  const start = async (budgetMs = 5, request: { materialMapping?: number[] } = {}) => {
    const before = device.uploads.length + sends;
    const answer = await rig.control.startOrHandOver(
      actor(USER),
      await printer(),
      { fileId: file.id, bedConfirmed: true, ...request },
      budgetMs,
    );
    // The file may still be on its way to the upload: `arrive` belongs to this start only once it got there.
    while (answer === 'sending' && device.uploads.length + sends === before) await soon();
    return answer;
  };
  const soon = () => new Promise((resolve) => setTimeout(resolve, 100));
  /** What follows an upload takes longer than any fixed pause on a busy machine. */
  const until = async (done: () => boolean) => {
    while (!done()) await soon();
  };
  const told = (times: number) => until(() => rig.dispatch.mock.calls.length === times);
  const code = async (work: Promise<unknown>) =>
    work.then(
      () => null,
      (error: unknown) => (error instanceof PrinterFailure ? error.code : error),
    );

  it('answers while a large file still travels, and starts it afterwards', async () => {
    slowUpload();
    expect(await start()).toBe('sending');
    expect(startState(await printer(), rig.now)).toBe('sending');
    expect(device.commands).toEqual([]);
    arrive();
    await until(() => device.commands.length === 1);
    expect(device.commands).toEqual([{ type: 'start', path: '/files/Wurfel.gcode', name: 'Würfel.gcode', plate: 1 }]);
    // The printer names the file as it stored it; the print still belongs to the person.
    rig.startSession(8);
    device.printing('Wurfel.gcode');
    await rig.settle(id);
    expect(await rig.control.openPrint(id)).toMatchObject({ userId: USER, usageId: 107 });
    expect(await pending()).toBeNull();
    expect(rig.dispatch).not.toHaveBeenCalled();
  });

  it('does not start over a change of filament that began while the file travelled', async () => {
    slowUpload();
    expect(await start()).toBe('sending');
    device.report({ filament: { operation: { step: 'loading', slot: 1 }, changers: [], problem: null } });
    arrive();
    await told(1);
    expect(device.commands).toEqual([]);
    expect(rig.dispatch).toHaveBeenCalledTimes(1);
    expect(await pending()).toBeNull();
  });

  it('tells the person when it fails after the answer', async () => {
    slowUpload();
    expect(await start()).toBe('sending');
    arrive(new Error('secret address'));
    await told(1);
    expect(rig.dispatch).toHaveBeenCalledTimes(1);
    expect(rig.dispatch.mock.calls[0][0]).toMatchObject({
      recipients: [USER],
      title: 'Your print was not started',
      body: expect.stringContaining('could not be sent'),
      email: { template: 'print-not-started' },
    });
    expect(JSON.stringify(rig.dispatch.mock.calls)).not.toContain('secret');
    expect(await pending()).toBeNull();
  });

  it('does not say that a print did not start when nobody knows', async () => {
    slowUpload();
    device.result = { outcome: 'unconfirmed' };
    expect(await start()).toBe('sending');
    arrive();
    await told(1);
    expect(rig.dispatch).toHaveBeenCalledTimes(1);
    expect(rig.dispatch.mock.calls[0][0]).toMatchObject({
      title: 'Did your print start?',
      email: { template: 'print-unconfirmed' },
    });
    expect(startState(await printer(), rig.now)).toBe('unconfirmed');
  });

  it.each([
    [new PrinterError('auth_failed'), 'rejected_credentials'],
    [new PrinterError('rejected', 'status_507'), 'rejected_status'],
    [new PrinterError('rejected', '192.0.2.3 said no'), 'upload_failed'],
  ])('says why the printer did not take the file: %s', async (error, expected) => {
    slowUpload();
    const refused = start(60_000);
    while (sends === 0) await soon();
    arrive(error);
    expect(await code(refused)).toBe(expected);
  });

  it('answers with the failure itself when it is known in time', async () => {
    device.result = { outcome: 'rejected' };
    expect(await code(start(5000))).toBe('rejected');
    expect(rig.dispatch).not.toHaveBeenCalled();
    expect(await pending()).toBeNull();
  });

  it('says for a while that a start was never confirmed, and still knows whose it is', async () => {
    device.result = { outcome: 'unconfirmed' };
    expect(await code(start(5000))).toBe('unconfirmed');
    expect(startState(await printer(), rig.now)).toBe('unconfirmed');
    expect(await pending()).toMatchObject({ userId: USER, path: expect.any(String) });
    expect(await code(start(5000))).toBe('start_open');
    rig.passes(PENDING_START_MS / 1000);
    device.result = { outcome: 'confirmed' };
    expect(await code(start(5000))).toBeNull();
  });

  it('does not send a result that is outdated', async () => {
    // A result of the slicer whose file is gone is not what would be shown.
    await rig.store.tables.files.update({ id: file.id }, { projectId: 999 });
    expect(await code(start())).toBe('file_outdated');
    expect(device.uploads).toEqual([]);
    expect(device.commands).toEqual([]);
    expect(await pending()).toBeNull();
  });

  it('does not start a file that was taken from the printer while it travelled, but one that was deleted', async () => {
    const other = await rig.addPrinter('second.local', 2);
    slowUpload();
    const taken = start(60_000);
    while (sends === 0) await soon();
    await rig.files.setPrinters(file, [other.id]);
    arrive();
    expect(await code(taken)).toBe('file_missing');
    expect(device.commands).toEqual([]);

    await rig.files.setPrinters(file, [id]);
    const before = sends;
    const deleted = start(60_000);
    while (sends === before) await soon();
    await rig.files.remove(file);
    arrive();
    expect(await code(deleted)).toBeNull();
    expect(device.commands).toHaveLength(1);
  });

  it('holds the printer for as long as the file travels', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    slowUpload();
    const before = sends;
    const first = rig.control.start(actor(USER), await printer(), { fileId: file.id, bedConfirmed: true });
    // Time must not pass before the file is on its way.
    while (sends === before) await new Promise((resolve) => setImmediate(resolve));
    for (let step = 0; step < 8; step++) {
      rig.passes(PENDING_START_MS / 4000);
      await jest.advanceTimersByTimeAsync(PENDING_START_MS / 4);
    }
    jest.useRealTimers();
    expect(await code(start())).toBe('busy');
    arrive();
    await first;
    expect(device.commands).toHaveLength(1);
  });

  it('gives a printer free that somebody held and never started, and does not take it away again', async () => {
    slowUpload();
    const first = rig.control.start(actor(USER), await printer(), { fileId: file.id, bedConfirmed: true });
    await until(() => sends === 1);
    const arriveFirst = arrive;
    rig.passes(PENDING_START_MS / 1000 + 1);
    expect(await start()).toBe('sending');
    const second = await pending();
    // The first one fails now: that must not end the reservation of the second.
    arriveFirst(new Error('late'));
    expect(await code(first)).toBe('upload_failed');
    expect(await pending()).toEqual(second);
    arrive();
    await until(() => device.commands.length === 1);
    expect(device.commands).toHaveLength(1);
  });

  it('does not start when the session ended or the printer began something else meanwhile', async () => {
    slowUpload();
    await start();
    rig.endSessions();
    arrive();
    await told(1);
    expect(device.commands).toEqual([]);
    rig.startSession(USER);
    await start();
    device.printing('other.gcode');
    arrive();
    await told(2);
    expect(device.commands).toEqual([]);
    expect(rig.dispatch).toHaveBeenCalledTimes(2);
  });

  const slot = (number: number): MaterialSlot => ({
    slot: number,
    name: `Slot ${number}`,
    type: 'PLA',
    color: null,
    loaded: true,
  });

  it.each([[[]], [[7]], [[-1]], [[254, 0]]])(
    'refuses the slots %j, which the printer does not have',
    async (mapping) => {
      device.report({ materials: [slot(0), slot(1)] });
      expect(await code(start(5000, { materialMapping: mapping }))).toBe('mapping_needed');
      expect(device.uploads).toEqual([]);
    },
  );

  it('does not start while a change of filament waits for an answer', async () => {
    const problem = { code: 'waiting' as const, text: null, answers: ['retry' as const, 'abort' as const] };
    device.report({ filament: { operation: null, changers: [], problem } });
    expect(await code(start())).toBe('filament_waiting');
    expect(device.uploads).toEqual([]);
  });

  it('ignores a slot for a filament the plate does not use', async () => {
    device.report({ materials: [slot(0), slot(1)] });
    await start(5000, { materialMapping: [1, 99] });
    expect(device.commands).toEqual([expect.objectContaining({ materialMapping: [1] })]);
  });

  it('shows people the name of their own file although they may not see who uses the machine', async () => {
    rig.host.noAttribution.add(USER).add(8);
    device.printing('own.gcode');
    await rig.settle(id);
    expect(await rig.control.rightsOf(actor(USER), await printer())).toMatchObject({ details: true });
    rig.startSession(8);
    expect(await rig.control.rightsOf(actor(8), await printer())).toMatchObject({ details: false });
  });

  it('goes by the settings and the session at the time the file has arrived', async () => {
    slowUpload();
    const refused = rig.control.start(actor(USER), await printer(), { fileId: file.id, bedConfirmed: true });
    await until(() => sends === 1);
    await rig.admin.settings(actor(1), id, { membersUpload: false });
    arrive();
    expect(await code(refused)).toBe('not_allowed');
    await rig.admin.settings(actor(1), id, { membersUpload: true });

    const moved = rig.control.start(actor(USER), await printer(), { fileId: file.id, bedConfirmed: true });
    await until(() => sends === 2);
    await rig.admin.settings(actor(1), id, { resourceId: 2 });
    arrive();
    expect(await code(moved)).toBe('no_session');
    await rig.admin.settings(actor(1), id, { resourceId: 1 });

    const reconnected = rig.control.start(actor(USER), await printer(), { fileId: file.id, bedConfirmed: true });
    await until(() => sends === 3);
    await rig.admin.update(actor(1), id, { apiKey: 'other' });
    await rig.connections.sync(id);
    arrive();
    expect(await code(reconnected)).toBe('offline');
    expect(device.commands).toEqual([]);

    slowUpload();
    const started = rig.control.start(actor(USER), await printer(), { fileId: file.id, bedConfirmed: true });
    await until(() => sends === 4);
    rig.endSessions();
    rig.startSession(USER, 1, 207);
    arrive();
    await started;
    device.printing('Wurfel.gcode');
    await rig.settle(id);
    expect(await rig.control.openPrint(id)).toMatchObject({ usageId: 207 });
  });
});
