import type { PrinterSnapshot } from '../drivers/contract';
import { PrinterRig } from '../testing/rig.test-utils';
import type { PrintEvent } from './print-events';

describe('prints seen by two API instances', () => {
  let one: PrinterRig;
  let two: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];
  let events: [string[], string[]];

  beforeEach(async () => {
    one = await new PrinterRig().start();
    ({ id, device } = await one.addPrinter());
    device.metadata = { grams: 100 };
    two = await new PrinterRig({ share: one }).start();
    device.report({});
    await settle();
    events = [[], []];
    [one, two].forEach((rig, index) =>
      rig.recorder.onEvent(({ occurrence }: PrintEvent) => events[index].push(occurrence.id)),
    );
  });
  afterEach(async () => {
    await two.stop();
    await one.stop();
  });

  const settle = async () => {
    await one.settle(id);
    await two.settle(id);
    await one.settle(id);
  };
  const prints = () => one.store.tables.prints.find({ orderBy: [{ field: 'id' }] });
  /** What only one instance hears, as when the other lags behind. */
  const hears = async (rig: PrinterRig, previous: Partial<PrinterSnapshot>, snapshot: Partial<PrinterSnapshot>) => {
    rig.recorder.handle({
      printerId: id,
      previous: { ...device.snapshot, ...previous },
      snapshot: { ...device.snapshot, ...snapshot },
      first: false,
    });
    await rig.settle(id);
  };

  it('counts a print once and tells both instances every event', async () => {
    one.startSession(7);
    device.printing('part.gcode');
    await settle();
    one.passes(60);
    device.report({ progress: 40 });
    await settle();
    device.report({ state: 'paused' });
    await settle();
    device.report({ state: 'printing' });
    await settle();
    one.passes(60);
    device.report({ state: 'finished', progress: 100 });
    await settle();

    const [print, ...others] = await prints();
    expect(others).toEqual([]);
    expect(print).toMatchObject({ result: 'finished', pauses: 1, usedMg: 100_000, countedMg: 100_000 });
    const printer = await one.admin.require(id);
    expect(printer.materialTotalMg).toBe(100_000);
    expect(printer.printSeconds).toBe(120);
    expect(one.dispatch.mock.calls.length + two.dispatch.mock.calls.length).toBe(1);
    // Flows start on whichever instance holds the device, which need not be the one that recorded the print.
    const all = ['started', 'paused:1', 'resumed:1', 'finished'].map((event) => `print:${print.id}:${event}`);
    expect(events).toEqual([all, all]);
  });

  it('does not open a print again that another instance has closed a moment ago', async () => {
    device.printing('part.gcode');
    await settle();
    await hears(one, {}, { state: 'finished', progress: 100 });
    // The other one still hears of the print.
    await hears(two, {}, { progress: 99 });
    expect((await prints()).map(({ result }) => result)).toEqual(['finished']);
  });

  it('does not close the next print for news about the one before', async () => {
    device.printing('part.gcode');
    await settle();
    await hears(one, {}, { state: 'finished', progress: 100 });
    await hears(one, { state: 'finished' }, { state: 'printing', progress: 0 });
    // The other one hears only now that the first print is over.
    await hears(two, {}, { state: 'finished', progress: 100 });
    expect((await prints()).map(({ result }) => result)).toEqual(['finished', null]);
    // The same with another file.
    await hears(one, {}, { state: 'cancelled' });
    const job = { id: null, fileName: 'other.gcode', filePath: null };
    await hears(one, { state: 'cancelled' }, { state: 'printing', progress: 0, job });
    await hears(two, { state: 'finished' }, { state: 'printing', progress: 0 });
    expect((await prints()).map(({ result }) => result)).toEqual(['finished', 'cancelled', null]);
  });

  it('keeps a pause when the other instance only counts time', async () => {
    device.printing('part.gcode');
    await settle();
    await hears(one, {}, { state: 'paused' });
    // The other one has not heard of the pause.
    one.passes(30);
    await two.recorder.tick();
    await two.settle(id);
    expect((await prints())[0]).toMatchObject({ state: 'paused', pauses: 1 });
  });

  it('follows printers that the other instance adds, changes and deletes', async () => {
    const printer = await two.admin.add({ id: 1 }, { driver: 'moonraker', host: 'new.local', name: 'New' });
    expect(one.connections.connection(printer.id)).toBeNull();
    await one.connections.reconcile();
    await one.connections.sync(printer.id);
    expect(one.connections.connection(printer.id)).not.toBeNull();

    const changed: number[] = [];
    one.store.onChange((printerId) => changed.push(printerId));
    await one.connections.reconcile();
    expect(changed).toEqual([]);
    await two.admin.rename({ id: 1 }, printer.id, 'Other');
    await one.connections.reconcile();
    expect(changed).toEqual([printer.id]);

    await two.admin.remove({ id: 1 }, printer.id);
    await one.connections.reconcile();
    await one.connections.sync(printer.id);
    expect(one.connections.connection(printer.id)).toBeNull();
  });

  it('starts a print once when both instances are asked', async () => {
    one.startSession(7);
    const { Readable } = await import('node:stream');
    const file = await one.files.save(
      await one.admin.require(id),
      7,
      'a.gcode',
      Readable.from([Buffer.from('G1 X0\n')]),
    );
    two.files.folder = one.files.folder;
    const request = { fileId: file.id, bedConfirmed: true };
    const printer = await one.admin.require(id);
    const results = await Promise.allSettled([
      one.control.start({ id: 7 }, printer, request),
      two.control.start({ id: 7 }, printer, request),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(device.commands.filter(({ type }) => type === 'start')).toHaveLength(1);
  });

  it('does not take old news for the next run of the same file', async () => {
    device.printing('part.gcode');
    await settle();
    one.passes(60);
    device.report({ progress: 80 });
    await settle();
    await hears(one, {}, { state: 'cancelled' });
    await hears(one, { state: 'cancelled' }, { state: 'printing', progress: 0 });
    // The other one still hears of the first run.
    await hears(two, {}, { progress: 81 });
    await hears(one, { progress: 0 }, { progress: 2 });
    expect((await prints()).map(({ result, progress }) => [result, progress])).toEqual([
      ['cancelled', 80],
      [null, 2],
    ]);
    expect((await one.admin.require(id)).materialTotalMg).toBe(82_000);
  });

  it('counts the whole time although one instance loses contact again and again', async () => {
    device.printing('part.gcode');
    await settle();
    for (let round = 1; round <= 10; round++) {
      one.passes(10);
      await hears(two, {}, { online: false });
      one.passes(5);
      // It writes the progress, but cannot say what happened while it had no contact.
      await hears(two, { online: false }, { progress: round });
      one.passes(15);
      await one.recorder.tick();
      await one.settle(id);
    }
    expect((await one.admin.require(id)).printSeconds).toBe(300);
  });

  it('leaves the automatic pause to the instance that has contact', async () => {
    await one.admin.settings({ id: 1 }, id, { noSessionAction: 'pause' });
    device.printing('part.gcode');
    await settle();
    const [print] = await prints();
    const enforce = (rig: PrinterRig) =>
      (rig.recorder as unknown as { policy: { enforce(id: number, print: number): Promise<void> } }).policy.enforce(
        id,
        print.id,
      );
    jest.spyOn(two.connections, 'snapshot').mockReturnValue({ ...device.snapshot, online: false });
    await enforce(two);
    expect(device.commands).toEqual([]);
    await enforce(one);
    expect(device.commands).toEqual([{ type: 'pause' }]);
  });
});
