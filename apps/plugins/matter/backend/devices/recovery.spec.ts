// Reading what the history missed from the device's event log, page by page.
import type { DeviceEventPayload, EventReadResult } from '@attraccess/matter-contract';
import { createMatterHarness, facts, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import { MAX_RECOVERY_PAGES } from './recovery.service';

const DOOR_LOCK = 0x0101;

const event = (eventNumber: string, extra: Partial<DeviceEventPayload> = {}): DeviceEventPayload => ({
  fabricId: '4242',
  nodeId: '5',
  endpointId: 1,
  clusterId: DOOR_LOCK,
  eventId: 2,
  eventNumber,
  priority: 'critical',
  deviceTimestamp: null,
  systemTimestampMs: 1_000,
  receivedAt: new Date().toISOString(),
  data: { lockOperationType: 1, operationSource: 3, userIndex: 2 },
  source: 'subscription',
  device: facts({ nodeLabel: 'Front door', productName: 'Lock' }),
  ...extra,
});

describe('history recovery', () => {
  let h: MatterHarness;
  /** The device's event log holds events up to this number; one event per page. */
  let newest: number;
  /** How the page starting at an event number is answered, instead of the log. */
  let page: (from: number) => Partial<EventReadResult> | null;

  beforeEach(async () => {
    h = createMatterHarness();
    h.fake.nodes = [node('5')];
    newest = 100;
    page = () => null;
    h.fake.handlers['nodes.events.read'] = ({ body }) => {
      const from = Number(body?.eventMin);
      const has = from <= newest;
      return {
        fabricId: '4242',
        nodeId: '5',
        status: 'complete',
        reason: null,
        eventMin: String(from),
        oldestEventNumber: has ? String(from) : null,
        newestEventNumber: has ? String(from) : null,
        hasMore: from < newest,
        events: has ? [event(String(from), { source: 'read' })] : [],
        ...page(from),
      };
    };
    // Event 3 was applied; observation broke after it.
    await h.events.ingestEvent(event('3'), new Date().toISOString());
    await h.events.markUnobserved();
  });
  afterEach(() => h.close());

  const readFrom = () => h.fake.sent('nodes.events.read').map((call) => Number(call.body?.eventMin));
  const recovered = () => h.entries().filter((entry) => entry.details.observation === 'recovered').length;
  const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

  it('reads at most the page limit in one run, and the next run continues after the last page', async () => {
    await h.recovery.recover();
    expect(readFrom()).toEqual(range(4, MAX_RECOVERY_PAGES));
    expect(recovered()).toBe(MAX_RECOVERY_PAGES);
    expect(await h.events.pendingRecovery()).toEqual([{ node: '4242:5', recoverFrom: String(4 + MAX_RECOVERY_PAGES) }]);

    newest = 4 + MAX_RECOVERY_PAGES + 1;
    await h.recovery.recover();
    expect(readFrom().slice(MAX_RECOVERY_PAGES)).toEqual([4 + MAX_RECOVERY_PAGES, 5 + MAX_RECOVERY_PAGES]);
    expect(recovered()).toBe(MAX_RECOVERY_PAGES + 2);
    expect(await h.events.pendingRecovery()).toEqual([]);
    expect(h.actions()).not.toContain('matter.history_gap');
  });

  it('stops at the page that has no more', async () => {
    newest = 6;
    await h.recovery.recover();
    expect(readFrom()).toEqual([4, 5, 6]);
    expect(await h.events.pendingRecovery()).toEqual([]);
  });

  it('records the range the device lost once, also when the read takes several runs', async () => {
    // The device no longer holds events 4 to 7.
    const truncated = { status: 'truncated' as const, oldestEventNumber: '8', newestEventNumber: '8' };
    page = (from) => (from === 4 ? { ...truncated, events: [event('8', { source: 'read' })] } : null);
    await h.recovery.recover();
    expect(await h.events.pendingRecovery()).toEqual([{ node: '4242:5', recoverFrom: String(8 + MAX_RECOVERY_PAGES) }]);
    await h.recovery.recover();
    await h.recovery.recover();
    const gaps = h.entries().filter((entry) => entry.action === 'matter.history_gap');
    expect(gaps.map((entry) => [entry.details.fromEventNumber, entry.details.toEventNumber])).toEqual([['4', '7']]);
  });

  it('keeps a node pending from where it was when the device stops answering, and writes nothing twice', async () => {
    page = (from) => (from === 7 ? { status: 'unavailable', reason: 'asleep', events: [], hasMore: false } : null);
    await h.recovery.recover();
    expect(readFrom()).toEqual([4, 5, 6, 7]);
    expect(recovered()).toBe(3);
    expect(await h.events.pendingRecovery()).toEqual([{ node: '4242:5', recoverFrom: '4' }]);

    page = () => null;
    newest = 8;
    await h.recovery.recover();
    expect(readFrom().slice(4)).toEqual([4, 5, 6, 7, 8]);
    expect(recovered()).toBe(5);
    expect(await h.events.pendingRecovery()).toEqual([]);
  });
});
