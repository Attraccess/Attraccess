import { Logger } from '@nestjs/common';
import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { globalHeartbeatKey, heartbeatKey } from '../node-executors';
import { FlowResourceMonitor } from './resource-monitor';

const noActivityNode = (id: string, minInactivityMinutes: number, extra: Partial<FlowNodeRecord> = {}) =>
  ({
    id,
    type: ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY,
    data: { minInactivityMinutes },
    resourceId: null,
    flowId: null,
    ...extra,
  }) as unknown as FlowNodeRecord;

function build(resourceNodes: FlowNodeRecord[], globalNodes: FlowNodeRecord[], activeResourceIds: number[]) {
  // The store answers what the adapter's SQL does: each own node pairs with its machine, each global node with
  // every machine that has an active session.
  const store = {
    findHeartbeatNodes: jest.fn(async () => globalNodes.map((node) => ({ node, paused: false }))),
    findInactivityTargets: jest.fn(async () => [
      ...resourceNodes.map((node) => ({ node, resourceId: node.resourceId as number })),
      ...(globalNodes.length > 0
        ? globalNodes.flatMap((node) => activeResourceIds.map((resourceId) => ({ node, resourceId })))
        : []),
    ]),
  };
  const repository = store;
  const activity = new Map<number, Date>();
  const heartbeats = new Map<string, Date>();
  const startFlow = jest.fn(async (..._args: unknown[]): Promise<never[]> => []);
  const health = { reportHealth: jest.fn(async () => undefined) };
  const monitor = new FlowResourceMonitor(
    store,
    activity,
    heartbeats,
    health as never,
    { time: (_name: string, fn: () => Promise<void>) => fn() } as never,
    startFlow,
    new Logger('test'),
  );
  return { monitor, activity, heartbeats, startFlow, health, repository };
}

describe('FlowResourceMonitor no-activity schedules', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-01-01T12:00:00Z'));
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  const minutes = (n: number) => new Date(Date.now() - n * 60_000);

  it('fires a global node for every machine with an active session, with that machine as triggering resource', async () => {
    const global = noActivityNode('g', 5, { flowId: 1 });
    const { monitor, activity, startFlow } = build([], [global], [10, 11]);
    activity.set(10, minutes(6));
    activity.set(11, minutes(6));

    await monitor.checkResourceActivity();

    expect(startFlow).toHaveBeenCalledWith(global, { payload: {} }, { triggeringResourceId: 10 });
    expect(startFlow).toHaveBeenCalledWith(global, { payload: {} }, { triggeringResourceId: 11 });
  });

  it('keeps global and resource no-activity nodes on the same machine on their own schedules', async () => {
    const own = noActivityNode('own', 5, { resourceId: 10 });
    const global = noActivityNode('g', 10, { flowId: 1 });
    const { monitor, activity, startFlow } = build([own], [global], [10]);
    activity.set(10, minutes(6));

    await monitor.checkResourceActivity();
    expect(startFlow.mock.calls.map(([node]) => (node as FlowNodeRecord).id)).toEqual(['own']);

    // The resource node fired at minute 6; at minute 11 it fires again and the global node fires for the first time.
    jest.setSystemTime(new Date(Date.now() + 5 * 60_000));
    await monitor.checkResourceActivity();
    expect(startFlow.mock.calls.map(([node]) => (node as FlowNodeRecord).id)).toEqual(['own', 'own', 'g']);

    // Neither firing touched the resource's last activity.
    expect(activity.get(10)).toEqual(minutes(11));
  });

  it('restarts the countdown on activity', async () => {
    const global = noActivityNode('g', 5, { flowId: 1 });
    const { monitor, activity, startFlow } = build([], [global], [10]);
    activity.set(10, minutes(6));
    await monitor.checkResourceActivity();
    activity.set(10, new Date());
    await monitor.checkResourceActivity();
    expect(startFlow).toHaveBeenCalledTimes(1);
  });

  it('starts at most ten runs at once and still fires every due pair', async () => {
    const global = noActivityNode('g', 5, { flowId: 1 });
    const machines = Array.from({ length: 25 }, (_, index) => 100 + index);
    const { monitor, activity, startFlow } = build([], [global], machines);
    for (const id of machines) activity.set(id, minutes(6));
    let running = 0;
    let peak = 0;
    startFlow.mockImplementation(async () => {
      running++;
      peak = Math.max(peak, running);
      await Promise.resolve();
      running--;
      return [] as never[];
    });

    await monitor.checkResourceActivity();

    expect(startFlow).toHaveBeenCalledTimes(25);
    expect(peak).toBe(10);
  });

  it('keeps firing later pairs when one run fails', async () => {
    const global = noActivityNode('g', 5, { flowId: 1 });
    const machines = Array.from({ length: 12 }, (_, index) => 100 + index);
    const { monitor, activity, startFlow } = build([], [global], machines);
    for (const id of machines) activity.set(id, minutes(6));
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    startFlow.mockRejectedValueOnce(new Error('boom'));

    await monitor.checkResourceActivity();

    expect(startFlow).toHaveBeenCalledTimes(12);
  });

  it('does not fire a paused flow (being edited), and does not fire it at once when the editor is done', async () => {
    const own = noActivityNode('own', 5, { resourceId: 10, flowId: 2 });
    const { monitor, activity, startFlow, repository } = build([own], [], []);
    activity.set(10, minutes(6));
    await monitor.checkResourceActivity();
    expect(startFlow).toHaveBeenCalledTimes(1);

    // Someone edits the flow for a while, long enough for the node to be due.
    repository.findInactivityTargets.mockResolvedValue([{ node: own, resourceId: 10, paused: true }]);
    jest.setSystemTime(new Date(Date.now() + 6 * 60_000));
    await monitor.checkResourceActivity();
    expect(startFlow).toHaveBeenCalledTimes(1);

    // Edited again right after it fired: when the editor leaves it waits for its time, as without the pause.
    repository.findInactivityTargets.mockResolvedValue([{ node: own, resourceId: 10 }]);
    await monitor.checkResourceActivity();
    expect(startFlow).toHaveBeenCalledTimes(2);
    repository.findInactivityTargets.mockResolvedValue([{ node: own, resourceId: 10, paused: true }]);
    jest.setSystemTime(new Date(Date.now() + 60_000));
    await monitor.checkResourceActivity();
    repository.findInactivityTargets.mockResolvedValue([{ node: own, resourceId: 10 }]);
    jest.setSystemTime(new Date(Date.now() + 60_000));
    await monitor.checkResourceActivity();
    expect(startFlow).toHaveBeenCalledTimes(2);
  });

  it('only loads no-activity nodes of enabled global flows', async () => {
    const { monitor, repository } = build([], [], [10]);
    await monitor.checkResourceActivity();
    // Which flows count as enabled global ones is the store's contract (see the adapter's persistence spec).
    expect(repository.findInactivityTargets).toHaveBeenCalledTimes(1);
  });
});

describe('FlowResourceMonitor heartbeats', () => {
  const heartbeatNode = (id: string, timeoutSeconds: number, extra: Partial<FlowNodeRecord>) =>
    ({
      id,
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT,
      data: { identifier: 'bridge', timeoutSeconds, unhealthyReason: 'gone' },
      resourceId: null,
      flowId: null,
      ...extra,
    }) as unknown as FlowNodeRecord;
  const secondsAgo = (n: number) => new Date(Date.now() - n * 1000);

  it('marks every resource that beat through a global node unhealthy after the timeout', async () => {
    const node = heartbeatNode('hb', 60, { flowId: 1 });
    const { monitor, heartbeats, health } = build([], [node], []);
    heartbeats.set(globalHeartbeatKey('hb', 7, 'bridge'), secondsAgo(120));
    heartbeats.set(globalHeartbeatKey('hb', 8, 'bridge'), new Date());

    await monitor.checkHealthHeartbeats();

    expect(health.reportHealth).toHaveBeenCalledTimes(1);
    expect(health.reportHealth).toHaveBeenCalledWith(
      expect.objectContaining({ resourceId: 7, identifier: 'bridge', reason: 'gone' }),
    );
    expect(heartbeats.has(globalHeartbeatKey('hb', 7, 'bridge'))).toBe(true);
  });

  it("does not judge a resource flow's beats with a global node of the same identifier", async () => {
    const own = heartbeatNode('own', 600, { resourceId: 7 });
    const global = heartbeatNode('hb', 60, { flowId: 1 });
    const { monitor, heartbeats, health } = build([], [own, global], []);
    heartbeats.set(heartbeatKey(7, 'bridge'), secondsAgo(120));

    await monitor.checkHealthHeartbeats();

    expect(health.reportHealth).not.toHaveBeenCalled();
    expect(heartbeats.has(heartbeatKey(7, 'bridge'))).toBe(true);
  });

  it("judges a resource node only by its own beats, not a global node's", async () => {
    const own = heartbeatNode('own', 60, { resourceId: 7 });
    const global = heartbeatNode('hb', 600, { flowId: 1 });
    const { monitor, heartbeats, health } = build([], [own, global], []);
    heartbeats.set(heartbeatKey(7, 'bridge'), secondsAgo(10));
    heartbeats.set(globalHeartbeatKey('hb', 7, 'bridge'), secondsAgo(120));

    await monitor.checkHealthHeartbeats();
    expect(health.reportHealth).not.toHaveBeenCalled();

    heartbeats.set(heartbeatKey(7, 'bridge'), secondsAgo(120));
    heartbeats.set(globalHeartbeatKey('hb', 7, 'bridge'), new Date());
    await monitor.checkHealthHeartbeats();
    expect(health.reportHealth).toHaveBeenCalledTimes(1);
    expect(health.reportHealth).toHaveBeenCalledWith(expect.objectContaining({ resourceId: 7, identifier: 'bridge' }));
  });

  it('keeps beats of current global nodes and drops those of removed nodes or old identifiers', async () => {
    const global = heartbeatNode('hb', 600, { flowId: 1 });
    const { monitor, heartbeats } = build([], [global], []);
    heartbeats.set(globalHeartbeatKey('hb', 7, 'bridge'), new Date());
    heartbeats.set(globalHeartbeatKey('hb', 7, 'old-name'), new Date());
    heartbeats.set(globalHeartbeatKey('removed', 7, 'bridge'), new Date());
    heartbeats.set(heartbeatKey(7, 'bridge'), new Date());

    await monitor.checkHealthHeartbeats();

    expect([...heartbeats.keys()]).toEqual([globalHeartbeatKey('hb', 7, 'bridge')]);
  });

  it('drops all beats when no heartbeat node is left', async () => {
    const { monitor, heartbeats } = build([], [], []);
    heartbeats.set(globalHeartbeatKey('hb', 7, 'bridge'), new Date());
    await monitor.checkHealthHeartbeats();
    expect(heartbeats.size).toBe(0);
  });

  describe('while someone edits the flow', () => {
    const silent = globalHeartbeatKey('hb', 7, 'bridge');
    const healthy = globalHeartbeatKey('hb', 8, 'bridge');

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-01-01T12:00:00Z'));
    });
    afterEach(() => jest.useRealTimers());

    /** A global heartbeat node with a timeout of two minutes, and what is saved of it. */
    const edited = () => {
      const node = heartbeatNode('hb', 120, { flowId: 1 });
      const built = build([], [node], []);
      const save = (saved: FlowNodeRecord | null, paused: boolean) =>
        built.repository.findHeartbeatNodes.mockResolvedValue(saved ? [{ node: saved, paused }] : []);
      const reported = () =>
        (built.health.reportHealth.mock.calls as unknown as Array<[{ resourceId: number }]>).map(
          ([report]) => report.resourceId,
        );
      const minutesLater = async (minutes: number) => {
        for (let minute = 0; minute < minutes; minute++) {
          jest.setSystemTime(Date.now() + 60_000);
          await built.monitor.checkHealthHeartbeats();
        }
      };
      built.heartbeats.set(silent, secondsAgo(60));
      built.heartbeats.set(healthy, secondsAgo(10));
      return { ...built, node, save, reported, minutesLater };
    };

    it('reports nothing, and gives every machine its full timeout from the end of the edit', async () => {
      const { heartbeats, node, save, reported, minutesLater } = edited();
      save(node, true);
      await minutesLater(10);
      expect(reported()).toEqual([]);
      expect([...heartbeats.keys()]).toEqual([silent, healthy]);

      save(node, false);
      await minutesLater(1);
      expect(reported()).toEqual([]);
      // Only the healthy machine beats again.
      heartbeats.set(healthy, new Date());
      await minutesLater(1);
      expect(reported()).toEqual([]);
      heartbeats.set(healthy, new Date());
      await minutesLater(1);
      expect(reported()).toEqual([7]);
    });

    it('notices an edit that begins and ends between two checks', async () => {
      const { monitor, node, save, reported, minutesLater } = edited();
      save(node, true);
      await monitor.trackHeartbeatPauses();
      jest.setSystemTime(Date.now() + 50_000);
      save(node, false);
      await monitor.trackHeartbeatPauses();

      // 60 s and 110 s after their last beats, but not yet two minutes after the edit.
      await minutesLater(1);
      expect(reported()).toEqual([]);
      await minutesLater(1);
      expect(reported()).toEqual([7, 8]);
    });

    it.each([
      ['nobody edits it', false],
      ['someone edits it', true],
    ])('starts over when the flow is switched off and on between two checks while %s', async (_when, editing) => {
      const { monitor, heartbeats, node, save, reported, minutesLater } = edited();
      if (editing) {
        save(node, true);
        await minutesLater(10);
      }
      save(null, false);
      await monitor.trackHeartbeatPauses();
      expect(heartbeats.size).toBe(0);
      save(node, false);
      await monitor.trackHeartbeatPauses();
      await minutesLater(5);
      expect(reported()).toEqual([]);
    });

    it.each([
      ['removed the node', () => null],
      ['changed its identifier', (node: FlowNodeRecord) => ({ ...node, data: { ...node.data, identifier: 'new' } })],
    ])('forgets the machines when the edit %s', async (_what, saved) => {
      const { heartbeats, node, save, reported, minutesLater } = edited();
      save(node, true);
      await minutesLater(2);
      save(saved(node) as FlowNodeRecord | null, false);
      await minutesLater(5);
      expect(heartbeats.size).toBe(0);
      expect(reported()).toEqual([]);
    });

    it("starts a resource flow's node over after the edit, as before", async () => {
      const { save, heartbeats, reported, minutesLater } = edited();
      const own = heartbeatNode('own', 120, { resourceId: 5, flowId: 2 });
      heartbeats.set(heartbeatKey(5, 'bridge'), secondsAgo(110));
      save(own, true);
      await minutesLater(3);
      expect(heartbeats.size).toBe(0);
      save(own, false);
      await minutesLater(2);
      expect(reported()).toEqual([]);
      await minutesLater(1);
      expect(reported()).toEqual([5]);
    });
  });
});
