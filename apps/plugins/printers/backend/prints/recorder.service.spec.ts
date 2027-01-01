import { sameText } from '../drivers/contract';
import { SESSION_GRACE_MS } from '../constants';
import { PrinterRig } from '../testing/rig.test-utils';

describe('print records', () => {
  let rig: PrinterRig;
  beforeEach(async () => {
    rig = await new PrinterRig().start();
  });
  afterEach(async () => {
    jest.useRealTimers();
    await rig.stop();
  });

  const prints = () => rig.store.tables.prints.find({ orderBy: [{ field: 'id' }] });
  const grams = async (printerId: number) => {
    const printer = await rig.store.get(printerId);
    if (!printer) throw new Error('gone');
    return (await rig.counters.of(printer)).materialGrams;
  };

  async function printingPrinter(metadata: { grams: number | null } | null = { grams: 100 }) {
    const added = await rig.addPrinter();
    added.device.metadata = metadata;
    added.device.report({});
    await rig.settle(added.id);
    return added;
  }

  async function print(added: Awaited<ReturnType<typeof printingPrinter>>, ...progress: number[]) {
    for (const value of progress) {
      rig.passes(60);
      added.device.report({ progress: value });
      await rig.settle(added.id);
    }
  }

  it('records a print once, with the person of the only session and the material of the file', async () => {
    const added = await printingPrinter();
    const usageId = rig.startSession(7);
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    await print(added, 50);
    await print(added, 100);
    added.device.report({ state: 'finished' });
    await rig.settle(added.id);

    expect(await prints()).toEqual([
      expect.objectContaining({ userId: 7, usageId, fileName: 'part.gcode', result: 'finished', usedMg: 100_000 }),
    ]);
    expect(await grams(added.id)).toBe(100);
    expect(rig.dispatch).toHaveBeenCalledTimes(1);
    expect(rig.dispatch.mock.calls[0][0]).toMatchObject({ recipients: [7] });
  });

  it('charges a cancelled print for its share and prefers what the printer measured', async () => {
    const added = await printingPrinter();
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    await print(added, 25);
    added.device.report({ state: 'cancelled' });
    await rig.settle(added.id);
    expect(await grams(added.id)).toBe(25);

    rig.passes(600);
    added.device.printing('other.gcode', { measuredGrams: 0 });
    await rig.settle(added.id);
    rig.passes(60);
    added.device.report({ progress: 50, measuredGrams: 3 });
    await rig.settle(added.id);
    added.device.report({ state: 'failed' });
    await rig.settle(added.id);
    expect((await prints())[1]).toMatchObject({ result: 'failed', measured: true, usedMg: 3000 });
    expect(await grams(added.id)).toBe(28);
  });

  // A Bambu percentage is one of time: heating and calibrating are more than half of a small print.
  it('estimates material from where printing began when the percentage counts the start routine too', async () => {
    const added = await printingPrinter();
    const start = async (fileName: string) => {
      added.device.printing(fileName, { state: 'preparing', progressIncludesStart: true });
      await rig.settle(added.id);
      added.device.report({ state: 'printing', progress: 55 });
      await rig.settle(added.id);
    };
    await start('part.gcode');
    expect((await prints())[0]).toMatchObject({ progress: 55, usedMg: 0 });
    await print(added, 64);
    added.device.report({ state: 'cancelled' });
    await rig.settle(added.id);
    expect((await prints())[0]).toMatchObject({ result: 'cancelled', progress: 64, usedMg: 20_000 });

    rig.passes(600);
    await start('other.gcode');
    await print(added, 100);
    added.device.report({ state: 'finished' });
    await rig.settle(added.id);
    expect((await prints())[1]).toMatchObject({ result: 'finished', usedMg: 100_000 });
  });

  it('never tells unknown material as 0, and does not hold up the next session', async () => {
    const added = await printingPrinter({ grams: null });
    rig.startSession(7);
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    await print(added, 40);
    expect(await grams(added.id)).toBeNull();
    added.device.report({ state: 'finished' });
    await rig.settle(added.id);
    // Still the session of that print: its cost is not known.
    expect(await grams(added.id)).toBeNull();
    rig.endSessions();
    expect(await grams(added.id)).toBe(0);
    rig.startSession(8, 1, 200);
    expect(await grams(added.id)).toBe(0);
  });

  it('holds up nobody for a print of unknown material that is no active session’s', async () => {
    const added = await printingPrinter({ grams: null });
    const printsOnItsOwn = async (fileName: string) => {
      added.device.printing(fileName);
      await rig.settle(added.id);
    };
    // Started at the printer: the first person still has to be able to start a session and claim it.
    await printsOnItsOwn('at-the-printer.gcode');
    expect(await grams(added.id)).toBe(0);
    rig.passes(120);
    rig.startSession(9);
    await rig.settle(added.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await prints())[0]).toMatchObject({ usageId: 109, usedMg: null });
    // Taken over: that session's cost is unknown now, also after the print.
    expect(await grams(added.id)).toBeNull();
    added.device.report({ state: 'finished' });
    await rig.settle(added.id);
    expect(await grams(added.id)).toBeNull();

    // The session is over while its next print still runs: the next person is not held up.
    added.device.report({ state: 'idle', job: null });
    await rig.settle(added.id);
    rig.passes(600);
    await printsOnItsOwn('long.gcode');
    expect(await grams(added.id)).toBeNull();
    rig.endSessions();
    expect(await grams(added.id)).toBe(0);
  });

  it('does not block the machine for a failed print, and still tells why it failed', async () => {
    const added = await printingPrinter();
    rig.startSession(7);
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    added.device.report({
      state: 'failed',
      faults: [{ code: 'print.failed', severity: 'warning', text: sameText('Extruder not hot enough') }],
    });
    await rig.settle(added.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(rig.health.size).toBe(0);
    expect(rig.dispatch.mock.calls[0][0]).toMatchObject({ body: expect.stringContaining('Extruder not hot enough') });
  });

  it('keeps a print through a lost connection and a restart, and records it once with two instances', async () => {
    const added = await printingPrinter();
    const second = new PrinterRig({ share: rig });
    second.recorder.onModuleInit();
    await second.connections.onApplicationBootstrap();
    try {
      added.device.printing('part.gcode');
      await rig.settle(added.id);
      await print(added, 30);
      added.device.cutOff();
      await rig.settle(added.id);
      added.device.report({
        online: true,
        state: 'printing',
        progress: 60,
        job: { id: null, fileName: 'part.gcode', filePath: null },
      });
      await rig.settle(added.id);
      added.device.report({ state: 'finished', progress: 100 });
      await rig.settle(added.id);
      await second.settle(added.id);
      expect(await prints()).toHaveLength(1);
      expect(await grams(added.id)).toBe(100);
    } finally {
      second.recorder.onModuleDestroy();
      await second.connections.onModuleDestroy();
    }
  });

  it('closes a print whose end nobody saw as unknown when another one runs', async () => {
    const added = await printingPrinter();
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    await print(added, 20);
    rig.passes(600);
    added.device.printing('next.gcode');
    await rig.settle(added.id);
    expect((await prints()).map(({ result, fileName }) => ({ result, fileName }))).toEqual([
      { result: 'unknown', fileName: 'part.gcode' },
      { result: null, fileName: 'next.gcode' },
    ]);
  });

  it('gives a print started without a session to whoever starts one within five minutes', async () => {
    const added = await printingPrinter();
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    rig.passes(120);
    rig.startSession(9);
    await rig.settle(added.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await prints())[0]).toMatchObject({ userId: 9, usageId: 109 });
  });

  it.each([
    ['pause', 1, 0],
    ['notify', 0, 1],
    ['none', 0, 0],
  ] as const)('after the grace period does "%s" for a print nobody claims', async (action, pauses, messages) => {
    const added = await printingPrinter();
    await rig.admin.settings({ id: 1 }, added.id, { noSessionAction: action });
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    added.device.printing('part.gcode');
    await rig.settle(added.id);
    rig.passes(SESSION_GRACE_MS / 1000 + 1);
    await jest.advanceTimersByTimeAsync(SESSION_GRACE_MS + 1000);
    await rig.settle(added.id);
    expect(added.device.commands.filter((command) => command.type === 'pause')).toHaveLength(pauses);
    expect(rig.dispatch).toHaveBeenCalledTimes(messages);
  });

  it('blocks the machine on a serious fault and frees it again', async () => {
    const added = await printingPrinter();
    added.device.report({ faults: [{ code: 'x', severity: 'serious', text: sameText('Nozzle blocked') }] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([...rig.health.values()]).toEqual([expect.stringContaining('Nozzle blocked')]);
    added.device.report({ faults: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(rig.health.size).toBe(0);
  });

  it('blocks the machine for an unreachable printer only when that is switched on', async () => {
    const added = await printingPrinter();
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    rig.printerHealth.offlineDelayMs = 5;
    added.device.cutOff();
    await settle();
    expect(rig.health.size).toBe(0);
    added.device.report({});
    await rig.admin.settings({ id: 1 }, added.id, { blockOnOffline: true });
    added.device.cutOff();
    await settle();
    expect([...rig.health.values()]).toEqual([expect.stringContaining('not reachable')]);
    added.device.report({});
    await settle();
    expect(rig.health.size).toBe(0);
  });
});
