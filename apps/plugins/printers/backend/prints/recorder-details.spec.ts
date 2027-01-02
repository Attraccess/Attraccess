import { sameText } from '../drivers/contract';
import { SESSION_GRACE_MS } from '../constants';
import type { PrinterSnapshot } from '../drivers/contract';
import { PrinterRig } from '../testing/rig.test-utils';
import { sameFile, sameJob, weightMg } from './material';

describe('details of print records', () => {
  let rig: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    device.metadata = { grams: 100 };
    device.report({});
    await rig.settle(id);
  });
  afterEach(async () => {
    jest.useRealTimers();
    await rig.stop();
  });

  const prints = () => rig.store.tables.prints.find({ orderBy: [{ field: 'id' }] });
  const says = async (patch: Partial<PrinterSnapshot>, seconds = 0) => {
    rig.passes(seconds);
    device.report(patch);
    await rig.settle(id);
  };
  const starts = async (fileName: string, patch: Partial<PrinterSnapshot> = {}) => {
    device.printing(fileName, patch);
    await rig.settle(id);
  };
  const bodies = () => rig.dispatch.mock.calls.map(([request]) => (request as { body: string }).body);

  it('records the same file again when it is started again at once', async () => {
    await starts('part.gcode');
    await says({ progress: 80 }, 60);
    await says({ state: 'cancelled' });
    await starts('part.gcode');
    expect((await prints()).map(({ result }) => result)).toEqual(['cancelled', null]);
  });

  it('knows a print by its file however the printer writes the name', () => {
    expect(sameFile('Benchy.gcode.3mf', 'benchy')).toBe(true);
    expect(sameFile('benchy.3mf', 'benchy.gcode')).toBe(true);
    expect(sameFile('v1.2', 'v1.3')).toBe(false);
    const print = { jobKey: null, fileName: 'a.gcode', progress: 60 };
    const now = (patch: Partial<PrinterSnapshot>) =>
      sameJob(print, { ...device.snapshot, job: { id: null, fileName: 'a', filePath: null }, ...patch });
    expect(now({ state: 'printing', progress: 5 })).toBe(false);
    // The percentage is 0 while the printer heats up again, and after a print was stopped.
    expect(now({ state: 'preparing', progress: 0 })).toBe(true);
    expect(now({ state: 'cancelled', progress: 0 })).toBe(true);
  });

  it('calls a stopped print cancelled although the printer has set its percentage back', async () => {
    await starts('part.gcode');
    await says({ progress: 60 }, 60);
    await says({ state: 'cancelled', progress: 0 });
    expect((await prints())[0]).toMatchObject({ result: 'cancelled', progress: 60, usedMg: 60_000 });
  });

  it('continues a print of a printer that tells only the job name after a restart', async () => {
    rig.startSession(7);
    await starts('benchy.gcode.3mf');
    await says({ progress: 30 }, 60);
    const restarted = new PrinterRig({ share: rig });
    await rig.recorder.onModuleDestroy();
    device.snapshot = { ...device.snapshot, job: { id: null, fileName: 'benchy', filePath: null } };
    await restarted.start();
    await restarted.settle(id);
    expect(await prints()).toEqual([expect.objectContaining({ result: null, userId: 7 })]);
    await restarted.stop();
  });

  it('does not lose the parts of a second between two reports', async () => {
    await starts('part.gcode');
    for (let step = 1; step <= 40; step++) await says({ progress: step }, 1.5);
    await says({ state: 'finished' });
    expect((await prints())[0].printingSeconds).toBe(60);
    expect((await rig.admin.require(id)).printSeconds).toBe(60);
  });

  it('believes no weight that cannot be', async () => {
    expect([null, undefined, 0, -1, Number.NaN, 1e9].map(weightMg)).toEqual([null, null, null, null, null, null]);
    expect(weightMg(12.5)).toBe(12_500);
    await starts('part.gcode', { measuredGrams: 1e12 });
    await says({ progress: 50 }, 60);
    expect((await prints())[0]).toMatchObject({ usedMg: 50_000, measured: false });
  });

  it('asks again for a weight that could not be read at first', async () => {
    device.metadata = null;
    await starts('part.gcode');
    await says({ progress: 50 }, 60);
    expect((await prints())[0].usedMg).toBeNull();
    device.metadata = { grams: 20 };
    await rig.recorder.tick();
    await rig.settle(id);
    expect((await prints())[0]).toMatchObject({ fileMg: 20_000, usedMg: 10_000 });
    expect((await rig.admin.require(id)).materialTotalMg).toBe(10_000);
  });

  it('tells of a pause only when the printer had a reason', async () => {
    const old = { code: 'old', severity: 'warning' as const, text: sameText('Clean the rods') };
    await says({ faults: [old] });
    rig.startSession(7);
    rig.passes(600);
    await starts('part.gcode');
    await says({ state: 'paused' }, 60);
    // Somebody paused it; the reminder has stood for long.
    expect(bodies()).toEqual([]);
    await says({ state: 'printing' });
    await says(
      { state: 'paused', faults: [old, { code: 'new', severity: 'warning', text: sameText('Out of filament') }] },
      60,
    );
    expect(bodies()).toEqual([expect.stringContaining('Out of filament')]);
    await says({ state: 'failed', faults: [{ code: 'end', severity: 'warning', text: sameText('Gave up') }] });
    expect(bodies()).toHaveLength(2);
    // The second message must not replace the first one.
    const keys = rig.dispatch.mock.calls.map(([request]) => (request as { dedupeKey: string }).dedupeKey);
    expect(new Set(keys).size).toBe(2);
  });

  describe('for a print without a session', () => {
    const recipients = () =>
      rig.dispatch.mock.calls.flatMap(([request]) => (request as { recipients: number[] }).recipients);
    const graceEnds = async () => {
      rig.passes(SESSION_GRACE_MS / 1000 + 1);
      await jest.advanceTimersByTimeAsync(SESSION_GRACE_MS + 1000);
      await rig.settle(id);
    };
    const without = async (action: string) => {
      rig.host.managers.add(1);
      await rig.admin.settings({ id: 1 }, id, { noSessionAction: action });
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
      await starts('part.gcode');
    };

    it('tells introducers and managers', async () => {
      await without('notify');
      await graceEnds();
      expect(recipients().sort()).toEqual([1, 50]);
    });

    it('tells them too when the printer could not be paused', async () => {
      await without('pause');
      device.result = { outcome: 'rejected', reason: 'status_409' };
      await graceEnds();
      expect(device.commands).toEqual([{ type: 'pause' }]);
      expect(recipients().sort()).toEqual([1, 50]);
    });

    it.each(['none', 'paused'])('does nothing when that is no longer needed: %s', async (what) => {
      await without('pause');
      if (what === 'none') await rig.admin.settings({ id: 1 }, id, { noSessionAction: 'none' });
      else await says({ state: 'paused' });
      await graceEnds();
      expect(device.commands).toEqual([]);
      expect(rig.dispatch).not.toHaveBeenCalled();
    });
  });

  it('does not count the time without contact', async () => {
    await starts('part.gcode');
    await says({ progress: 10 }, 60);
    const { snapshot } = device;
    device.cutOff();
    await rig.settle(id);
    rig.passes(3600);
    device.report(snapshot);
    await rig.settle(id);
    await says({ progress: 90 }, 60);
    await says({ state: 'finished' }, 60);
    expect((await prints())[0].printingSeconds).toBe(180);
  });

  it('tells the reason of a pause that comes a moment later, once', async () => {
    rig.startSession(7);
    rig.passes(600);
    await starts('part.gcode');
    await says({ state: 'paused' }, 60);
    const fault = (code: string) => ({ code, severity: 'serious' as const, text: sameText(`Fault ${code}`) });
    await says({ faults: [fault('a')] }, 1);
    await says({ faults: [fault('a'), fault('b')] }, 1);
    expect(bodies()).toEqual([expect.stringContaining('Fault a')]);
    // Long after somebody paused it, a new fault is not why.
    await says({ state: 'printing', faults: [] });
    await says({ state: 'paused' });
    await says({ faults: [fault('c')] }, 60);
    expect(bodies()).toHaveLength(1);
  });

  it('tells the end that was first seen by a new connection', async () => {
    const events: string[] = [];
    rig.recorder.onEvent(({ occurrence }) => events.push(occurrence.event));
    await starts('part.gcode');
    device.snapshot = { ...device.snapshot, state: 'finished', progress: 100 };
    await rig.admin.update({ id: 1 }, id, { apiKey: 'new' });
    await rig.connections.sync(id);
    await rig.settle(id);
    expect(events).toEqual(['started', 'finished']);
  });

  describe('whose percentage counts the start routine too', () => {
    const preparing = () => starts('part.gcode', { state: 'preparing', progress: 0, progressIncludesStart: true });
    const used = async () => (await prints())[0].usedMg;

    it('uses no material when it is stopped in there', async () => {
      await preparing();
      await says({ state: 'cancelled', progress: 40 }, 60);
      expect(await used()).toBe(0);
      expect((await rig.admin.require(id)).materialTotalMg).toBe(0);
    });

    it('uses none while it is paused in there, and counts from where it began to print', async () => {
      await preparing();
      await says({ state: 'paused', progress: 40 }, 60);
      expect(await used()).toBe(0);
      await says({ state: 'preparing', progress: 0 }, 60);
      await says({ state: 'printing', progress: 55 }, 60);
      await says({ progress: 64 }, 120);
      expect(await used()).toBe(20_000);
      // It heats again after a pause: it has begun long ago.
      await says({ state: 'paused' }, 60);
      await says({ state: 'preparing', progress: 0 }, 60);
      await says({ state: 'printing', progress: 73 }, 60);
      expect(await used()).toBe(40_000);
      await says({ state: 'finished', progress: 100 }, 60);
      expect(await used()).toBe(100_000);
    });

    it('counts all of it when it was never seen preparing', async () => {
      await starts('part.gcode', { progress: 30, progressIncludesStart: true });
      await says({ progress: 50 }, 120);
      await says({ state: 'paused' }, 10);
      await says({ state: 'preparing', progress: 0 }, 10);
      await says({ state: 'printing', progress: 60 }, 60);
      expect(await used()).toBe(60_000);
    });
  });
});
