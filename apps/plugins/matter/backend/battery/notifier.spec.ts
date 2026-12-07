// Battery notices end to end through the ingestion: a Power Source report is judged against the levels, sent once per
// language to everyone who may see Matter devices, and never again after a restart.
import { forgetBatteryNotices } from './notices';
import {
  createMatterHarness,
  endpoint,
  FABRIC_ID,
  health,
  node,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';

const POWER_SOURCE = 0x002f;
const PERCENT = 0x000c;
const LEVEL = 0x000e;
const REPLACE = 0x000f;
const VOLTAGE = 0x000b;
const BATTERY_FEATURE = 0b10;

const sensor = () =>
  node('5', {
    nodeLabel: 'Front door',
    endpoints: [
      endpoint(0, [0x0028]),
      endpoint(1, [POWER_SOURCE], {
        clusters: [
          {
            clusterId: POWER_SOURCE,
            role: 'server',
            revision: 1,
            featureMap: BATTERY_FEATURE,
            attributeIds: [PERCENT, LEVEL, REPLACE],
            acceptedCommandIds: [],
          },
        ],
      }),
    ],
  });

describe('Matter battery notifications', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [sensor()];
  });
  afterEach(() => h.close());

  /** The device now reports this half-percent value (0–200), charge level and replacement flag. */
  async function report(halfPercent: number, level = 0, replace = false) {
    const values: [number, unknown][] = [
      [PERCENT, halfPercent],
      [LEVEL, level],
      [REPLACE, replace],
    ];
    h.fake.attributes.set(
      '5',
      values.map(([attributeId, value]) => ({
        endpointId: 1,
        clusterId: POWER_SOURCE,
        attributeId,
        value: value as never,
      })),
    );
    h.fake.emit('device.state', {
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      clusterId: POWER_SOURCE,
      attributeId: PERCENT,
      value: halfPercent,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    });
    await h.ingestion.idle();
    await h.battery.evaluate({
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      clusterId: POWER_SOURCE,
      attributeId: PERCENT,
      value: halfPercent,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    } as never);
  }

  it('sends a low-battery notice once, per language, to the users who may see Matter devices', async () => {
    await report(100);
    expect(h.notifications.sent).toEqual([]);
    await report(40);
    await report(36);
    expect(h.notifications.recipients).toHaveBeenCalledWith(['matter.devices.read', 'matter.devices.manage']);
    expect(h.notifications.sent.map((sent) => [sent.recipients, sent.title])).toEqual([
      [[1], 'Battery low: Front door'],
      [[2], 'Batterie schwach: Front door'],
    ]);
    expect(h.notifications.sent[0]).toMatchObject({
      category: 'battery',
      url: '/matter/devices/5',
      body: expect.stringContaining('(20%)'),
      email: { template: 'battery-warning', variables: { device: { name: 'Front door', nodeId: '5' } } },
    });
    expect(h.notifications.sent[1].body).toContain('(20 %)');
  });

  it('follows the saved levels and sends critical after warning', async () => {
    await h.batterySettings.save({ warningPercent: 50, criticalPercent: 30 });
    await report(180);
    await report(100);
    expect(h.notifications.sent.map((sent) => sent.email)).toEqual([
      expect.objectContaining({ template: 'battery-warning' }),
      expect.objectContaining({ template: 'battery-warning' }),
    ]);
    await report(60);
    expect(h.notifications.sent).toHaveLength(4);
    expect(h.notifications.sent[3]).toMatchObject({ email: { template: 'battery-critical' } });
  });

  it('does not send again after a restart, and sends nothing for a device that is not reachable', async () => {
    await report(30);
    expect(h.notifications.sent).toHaveLength(2);
    const restarted = createMatterHarness({ fake: h.fake, shared: h.shared });
    await restarted.battery.evaluate({
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      clusterId: POWER_SOURCE,
      attributeId: PERCENT,
      value: 30,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    } as never);
    expect(h.notifications.sent).toHaveLength(2);
    await restarted.close();

    h.fake.health.set('5', health('5', { state: 'stale' }));
    await report(10, 0, true);
    expect(h.notifications.sent).toHaveLength(2);
  });

  it('shows when a replacement was detected and tells a device asking for a new battery', async () => {
    await report(30);
    await report(200, 0, true);
    const battery = (await h.state.read('5', 1)).capabilities.find((capability) => capability.key === 'battery');
    expect(battery?.values.find((value) => value.key === 'lastReplaced')).toMatchObject({ value: expect.any(String) });
    expect(h.notifications.sent.map((sent) => sent.email)).toContainEqual(
      expect.objectContaining({ template: 'battery-replacement' }),
    );
  });

  it('shows the stored last replacement after a restart, before the battery reports again', async () => {
    await report(30);
    await report(200);
    const stored = (await h.tables.batteryNotices.get(`${FABRIC_ID}:5:1`))?.replacedAt;
    expect(stored).toEqual(expect.any(String));
    await h.close();

    const restarted = createMatterHarness({ fake: h.fake, shared: h.shared });
    const lastReplaced = async () =>
      (await restarted.state.read('5', 1)).capabilities
        .find((capability) => capability.key === 'battery')
        ?.values.find((value) => value.key === 'lastReplaced')?.value;
    expect(await lastReplaced()).toBeNull();
    await restarted.battery.onModuleInit();
    expect(await lastReplaced()).toBe(stored);
    await restarted.close();
  });

  it('judges only the reports that can change a notice, and reads the device once for reports that queue up', async () => {
    await report(100);
    const node = jest.spyOn(h.reads, 'node');
    const payload = (attributeId: number) =>
      ({
        fabricId: FABRIC_ID,
        nodeId: '5',
        endpointId: 1,
        clusterId: POWER_SOURCE,
        attributeId,
        value: 3000,
        observedAt: new Date().toISOString(),
        source: 'subscription_report',
      }) as never;
    await h.battery.evaluate(payload(VOLTAGE));
    await h.battery.evaluate({ ...(payload(PERCENT) as object), clusterId: 0x0006 } as never);
    expect(node).not.toHaveBeenCalled();

    // Reports that arrive together are judged once.
    await Promise.all([PERCENT, LEVEL, REPLACE].map((attribute) => h.battery.evaluate(payload(attribute))));
    expect(node).toHaveBeenCalledTimes(1);
    // Reports that arrive while a judgement runs wait for it, then are judged once more, together.
    const first = h.battery.evaluate(payload(PERCENT));
    await waitFor(() => node.mock.calls.length === 2);
    await Promise.all([first, ...[LEVEL, REPLACE, PERCENT].map((attribute) => h.battery.evaluate(payload(attribute)))]);
    expect(node).toHaveBeenCalledTimes(3);
  });

  it('stores nothing when only the time would change, and looks up the recipients once per judgement', async () => {
    await report(100);
    const before = await h.tables.batteryNotices.get(`${FABRIC_ID}:5:1`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await report(100);
    expect(await h.tables.batteryNotices.get(`${FABRIC_ID}:5:1`)).toEqual(before);
    expect(h.notifications.recipients).not.toHaveBeenCalled();

    await report(10, 2, true);
    expect(h.notifications.sent.map((sent) => (sent.email as { template?: string }).template)).toEqual([
      'battery-critical',
      'battery-critical',
      'battery-replacement',
      'battery-replacement',
    ]);
    expect(h.notifications.recipients).toHaveBeenCalledTimes(1);
    expect(h.notifications.locales).toHaveBeenCalledTimes(1);
  });

  it('forgets the notices of a node that left the fabric, and only of that node', async () => {
    await report(100);
    const other = { ...(await h.tables.batteryNotices.get(`${FABRIC_ID}:5:1`)), endpoint: `${FABRIC_ID}:50:1` };
    await h.tables.batteryNotices.upsert(other as never, { conflictOn: ['endpoint'] });
    await forgetBatteryNotices(h.tables, FABRIC_ID, '5');
    expect((await h.tables.batteryNotices.find()).map((row) => row.endpoint)).toEqual([`${FABRIC_ID}:50:1`]);
  });

  it('rejects levels outside 0 < critical < warning ≤ 100', async () => {
    await expect(h.batterySettings.save({ warningPercent: 10, criticalPercent: 20 })).rejects.toThrow('critical level');
    expect(await h.batterySettings.levels()).toEqual({ warningPercent: 20, criticalPercent: 10 });
  });
});
