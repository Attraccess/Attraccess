import { PrinterRig } from '../testing/rig.test-utils';

describe('housekeeping', () => {
  let rig: PrinterRig;
  beforeEach(async () => {
    rig = await new PrinterRig().start();
  });
  afterEach(() => rig.stop());

  const DAY = 86_400;
  const history = async () => {
    const { id, device } = await rig.addPrinter();
    device.report({});
    for (const fileName of ['old.gcode', 'new.gcode', 'open.gcode']) {
      device.printing(fileName);
      await rig.settle(id);
      if (fileName === 'open.gcode') break;
      device.report({ state: 'finished' });
      await rig.settle(id);
      rig.passes(20 * DAY);
    }
    return async () => (await rig.store.tables.prints.find({ orderBy: [{ field: 'id' }] })).map((row) => row.fileName);
  };

  it('deletes prints older than the settings say, never the one that runs', async () => {
    const names = await history();
    await rig.store.saveSettings({ retentionDays: 30, maxUploadMb: 10 });
    await rig.housekeeping.run();
    expect(await names()).toEqual(['new.gcode', 'open.gcode']);
    rig.passes(400 * DAY);
    await rig.housekeeping.run();
    expect(await names()).toEqual(['open.gcode']);
  });

  it('keeps everything when the settings say so', async () => {
    const names = await history();
    await rig.store.saveSettings({ retentionDays: null, maxUploadMb: 10 });
    rig.passes(4000 * DAY);
    await rig.housekeeping.run();
    expect(await names()).toHaveLength(3);
  });

  it('removes files that belong to nobody, and survives a failure', async () => {
    const orphans = jest.spyOn(rig.files, 'removeOrphans').mockRejectedValue(new Error('disk'));
    await expect(rig.housekeeping.run()).resolves.toBeUndefined();
    expect(orphans).toHaveBeenCalledTimes(1);
  });
});
