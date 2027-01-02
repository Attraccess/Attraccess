import { PrinterRig } from '../testing/rig.test-utils';

describe('printer connections', () => {
  let rig: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    ({ id, device } = await rig.addPrinter());
    device.report({});
  });
  afterEach(() => rig.stop());

  it('passes on small changes now and then, important ones at once, and always the last one', async () => {
    rig.connections.quietMs = 60;
    const told: (string | number | null)[] = [];
    rig.connections.subscribe(({ snapshot }) =>
      told.push(snapshot.state === 'printing' ? snapshot.progress : snapshot.state),
    );
    device.printing('a.gcode');
    for (const progress of [1, 2, 3]) device.report({ progress });
    expect(told).toEqual([0]);
    // Whoever asks gets the newest value all the same.
    expect(rig.connections.snapshot(id).progress).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(told).toEqual([0, 3]);
    device.report({ progress: 4 });
    device.report({ state: 'finished' });
    expect(told.at(-1)).toBe('finished');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(told.filter((item) => item === 'finished')).toHaveLength(1);
  });

  it('hands over what was held back before a counter is read', async () => {
    rig.connections.quietMs = 60_000;
    device.metadata = { grams: 100 };
    device.printing('a.gcode');
    await rig.settle(id);
    device.report({ progress: 50 });
    const reading = await rig.provider.read({ deviceId: String(id), part: 'main', state: 'materialUsed' } as never);
    expect(reading).toMatchObject({ value: 50 });
  });

  it('keeps one connection when a printer is changed twice in a row', async () => {
    const connect = jest.spyOn(rig.brand.driver, 'connect');
    await rig.admin.update({ id: 1 }, id, { host: 'printer.local', apiKey: 'a' });
    await Promise.all([rig.connections.sync(id), rig.connections.sync(id), rig.connections.sync(id)]);
    expect(connect.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('goes on when the storage or a listener fails', async () => {
    rig.connections.subscribe(() => {
      throw new Error('listener');
    });
    expect(() => device.report({ state: 'paused' })).not.toThrow();
    const get = jest.spyOn(rig.store, 'get').mockRejectedValue(new Error('storage'));
    const list = jest.spyOn(rig.store, 'list').mockRejectedValue(new Error('storage'));
    await expect(rig.connections.sync(id)).resolves.toBeUndefined();
    await expect(rig.connections.reconcile()).resolves.toBeUndefined();
    await expect(rig.recorder.tick()).resolves.toBeUndefined();
    rig.store.changed(id);
    device.report({ state: 'idle' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    get.mockRestore();
    list.mockRestore();
    expect(rig.connections.snapshot(id).state).toBe('idle');
  });
});
