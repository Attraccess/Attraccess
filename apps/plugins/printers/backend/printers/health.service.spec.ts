import { sameText } from '../drivers/contract';
import { PrinterRig } from '../testing/rig.test-utils';

describe('machine health', () => {
  let rig: PrinterRig;
  let id: number;
  let device: Awaited<ReturnType<PrinterRig['addPrinter']>>['device'];
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
  const blocked = async (machines: number) => {
    for (let round = 0; round < 200 && rig.health.size !== machines; round++) await settle();
    expect(rig.health.size).toBe(machines);
  };
  const broken = [{ code: 'x', severity: 'serious' as const, text: sameText('Nozzle blocked') }];
  const admin = { id: 1 };

  beforeEach(async () => {
    rig = await new PrinterRig().start();
    rig.printerHealth.offlineDelayMs = 5;
    ({ id, device } = await rig.addPrinter());
    device.report({});
    await settle();
  });
  afterEach(() => rig.stop());

  it('says nothing more once blocking is switched off, also while the printer is away', async () => {
    device.report({ faults: broken });
    await blocked(1);
    rig.startSession(7);
    device.cutOff();
    await settle();
    // Offline is no sign that the error is gone.
    await blocked(1);
    await rig.admin.settings(admin, id, { blockOnError: false });
    await blocked(0);
  });

  it('frees the machine when blocking an unreachable printer is switched off', async () => {
    await rig.admin.settings(admin, id, { blockOnOffline: true });
    device.cutOff();
    await blocked(1);
    await rig.admin.settings(admin, id, { blockOnOffline: false });
    await blocked(0);
  });

  it('frees the machine a printer leaves, and blocks the one it moves to', async () => {
    device.report({ faults: broken });
    await settle();
    await rig.admin.settings(admin, id, { resourceId: 2 });
    await settle();
    expect([...rig.health.keys()]).toEqual([expect.stringMatching(/^2:/)]);
    await rig.admin.remove(admin, id);
    await blocked(0);
  });

  it('does not blame the machine a printer left while it was away', async () => {
    await rig.admin.settings(admin, id, { blockOnOffline: true });
    rig.printerHealth.offlineDelayMs = 60;
    device.cutOff();
    await settle();
    await rig.admin.settings(admin, id, { resourceId: null });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(rig.health.size).toBe(0);
  });

  it('corrects what was said before a restart', async () => {
    const restarted = new PrinterRig({ share: rig });
    restarted.health.set('1:printer-offline', 'Printer: the printer is not reachable');
    await restarted.start();
    await settle();
    expect(restarted.health.size).toBe(0);
    await restarted.stop();
  });

  it('tries again when a change could not be stored', async () => {
    device.report({ faults: broken });
    await blocked(1);
    const { resourceHealth } = rig.context;
    if (!resourceHealth) throw new Error('no resource health');
    jest.spyOn(resourceHealth, 'clear').mockRejectedValueOnce(new Error('database'));
    device.report({ faults: [] });
    await settle();
    expect(rig.health.size).toBe(1);
    await rig.printerHealth.reconcile();
    await blocked(0);
  });

  it('blocks only when no API instance has contact, and frees the machine another one blocked', async () => {
    const other = new PrinterRig({ share: rig });
    await other.start();
    for (const { printerHealth } of [rig, other]) {
      printerHealth.offlineDelayMs = 300;
      printerHealth.checkMs = 20;
    }
    const reconcile = async () => {
      await rig.printerHealth.reconcile();
      await other.printerHealth.reconcile();
      await settle();
    };
    await rig.admin.settings(admin, id, { blockOnOffline: true });
    await other.connections.reconcile();
    // Only this one loses the printer.
    const lost = jest.spyOn(other.connections, 'snapshot').mockReturnValue({ ...device.snapshot, online: false });
    for (let round = 0; round < 12; round++) {
      await reconcile();
      expect(rig.health.size).toBe(0);
    }
    // What it said before it stopped, which this instance never heard of.
    other.printerHealth.onModuleDestroy();
    rig.health.set('1:printer-offline', 'the printer is not reachable');
    await rig.printerHealth.reconcile();
    await blocked(0);
    lost.mockRestore();
    await other.stop();
  });

  it('frees an error block once an unused machine has lost its printer, and blocks it again when it returns', async () => {
    device.report({ faults: broken });
    await blocked(1);
    rig.startSession(7);
    device.cutOff();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await rig.printerHealth.reconcile();
    await settle();
    expect(rig.health.size).toBe(1);
    // The plug cuts the power when the session ends: nobody could start it again while it stays blocked.
    rig.endSessions();
    await rig.printerHealth.reconcile();
    await blocked(0);
    device.report({ faults: broken });
    await blocked(1);
  });

  it('counts a dropout from its own beginning, also when the check in between failed', async () => {
    rig.printerHealth.offlineDelayMs = 400;
    device.report({ faults: broken });
    await blocked(1);
    device.cutOff();
    await settle();
    const get = jest.spyOn(rig.store, 'get').mockRejectedValue(new Error('database'));
    await new Promise((resolve) => setTimeout(resolve, 420));
    device.report({ faults: broken });
    await settle();
    get.mockRestore();
    device.cutOff();
    await settle();
    await rig.printerHealth.reconcile();
    await settle();
    expect(rig.health.size).toBe(1);
    await blocked(0);
  });

  it('keeps an error block through a short dropout', async () => {
    rig.printerHealth.offlineDelayMs = 60_000;
    device.report({ faults: broken });
    await blocked(1);
    device.cutOff();
    await settle();
    await rig.printerHealth.reconcile();
    await settle();
    expect(rig.health.size).toBe(1);
  });

  it('keeps an error block while another API instance has contact, and learns it again after a restart', async () => {
    const other = new PrinterRig({ share: rig });
    await other.start();
    for (const { printerHealth } of [rig, other]) {
      printerHealth.offlineDelayMs = 300;
      printerHealth.checkMs = 20;
    }
    device.report({ faults: broken });
    await blocked(1);
    await other.connections.reconcile();
    const lost = jest.spyOn(other.connections, 'snapshot').mockReturnValue({ ...device.snapshot, online: false });
    for (let round = 0; round < 12; round++) {
      await rig.printerHealth.reconcile();
      await other.printerHealth.reconcile();
      await settle();
      expect(rig.health.size).toBe(1);
    }
    lost.mockRestore();
    await other.stop();
    // Restarted with the printer already without power: the stored entry is learned and cleared after the delay.
    rig.printerHealth.onModuleDestroy();
    device.cutOff();
    const restarted = new PrinterRig({ share: rig });
    restarted.printerHealth.offlineDelayMs = 20;
    restarted.printerHealth.checkMs = 10;
    await restarted.start();
    await blocked(0);
    await restarted.stop();
  });
});
