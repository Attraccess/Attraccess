// What the event stream carries: only payloads of the contract are applied, and missed events are marked for recovery.
import { createMatterHarness, FABRIC_ID, health, type MatterHarness } from '../testing/matter-harness.test-utils';
import { nodeKey } from './subject';

const event = (eventNumber: string, nodeId = '5') => ({
  fabricId: FABRIC_ID,
  nodeId,
  endpointId: 1,
  clusterId: 0x0101,
  eventId: 2,
  eventNumber,
  priority: 'info' as const,
  deviceTimestamp: null,
  systemTimestampMs: 1,
  receivedAt: new Date().toISOString(),
  data: {},
  source: 'subscription' as const,
});

describe('Matter event ingestion', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
  });
  afterEach(() => h.close());

  it.each(['device.state', 'command.outcome', 'device.event', 'subscription.report', 'something.else'])(
    'ignores a %s event that does not match the contract',
    async (type) => {
      const ingest = jest.spyOn(h.events, 'ingest');
      const outcome = jest.spyOn(h.commands, 'sidecarOutcome');
      const report = jest.spyOn(h.commands, 'report');
      h.fake.emit(type, { nonsense: true });
      await h.ingestion.idle();
      expect([ingest.mock.calls, outcome.mock.calls, report.mock.calls]).toEqual([[], [], []]);
    },
  );

  it('hands each event of the contract to its consumer', async () => {
    const ingest = jest.spyOn(h.events, 'ingest').mockResolvedValue([]);
    const outcome = jest.spyOn(h.commands, 'sidecarOutcome');
    const report = jest.spyOn(h.commands, 'report');
    h.fake.emit('command.outcome', {
      requestId: '00000000-0000-4000-8000-000000000001',
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      outcome: 'accepted',
      acceptedAt: new Date().toISOString(),
      reportedAt: null,
    });
    h.fake.emit('device.state', {
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      clusterId: 6,
      attributeId: 0,
      value: true,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    });
    h.fake.emit('device.event', event('7'));
    h.fake.emit('subscription.report', health('5'));
    await h.ingestion.idle();
    expect(ingest.mock.calls.map(([events]) => events[0].type)).toEqual(['device.event', 'subscription.report']);
    expect(outcome).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a bridged device', 0x0039, 0x0011, 1],
    ['the node', 0x0028, 0x0011, 1],
    ['an ordinary value', 0x0006, 0x0000, 0],
  ])('refreshes the device views when the reachability of %s changes', async (_what, clusterId, attributeId, times) => {
    const inventory = jest.spyOn(h.bus, 'inventoryChanged');
    h.fake.emit('device.state', {
      fabricId: FABRIC_ID,
      nodeId: '5',
      endpointId: 1,
      clusterId,
      attributeId,
      value: false,
      observedAt: new Date().toISOString(),
      source: 'subscription_report',
    });
    await h.ingestion.idle();
    expect(inventory).toHaveBeenCalledTimes(times);
  });

  it('marks each node to recover from the lowest missed event', async () => {
    await h.events.markMissed([event('9'), event('7'), event('4', '6')]);
    await h.events.markMissed([event('12')]);
    const row = await h.tables.nodeHistory.get(nodeKey(FABRIC_ID, '5'));
    expect(row).toMatchObject({ recoverFrom: '7', unobservedSince: expect.any(String) });
    await h.events.markMissed([event('3')]);
    expect((await h.tables.nodeHistory.get(nodeKey(FABRIC_ID, '5')))?.recoverFrom).toBe('3');
    expect((await h.tables.nodeHistory.get(nodeKey(FABRIC_ID, '6')))?.recoverFrom).toBe('4');
  });
});
