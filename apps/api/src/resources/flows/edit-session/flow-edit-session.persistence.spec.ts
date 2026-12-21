import { Flow, Resource, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType, type FlowCanvasInput } from '@attraccess/application-models';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmFlowEditLeaseStore } from '../../../database/adapters/flows/typeorm-flow-edit-lease.store';
import { TypeOrmFlowTriggerStore } from '../../../database/adapters/flows/typeorm-flow-trigger.store';
import { TypeOrmFlowGraphStore } from '../../../database/adapters/flows/typeorm-flow-graph.store';
import { ResourceFlowsExecutorService } from '../execution/resource-flows-executor.service';
import { resetTestFixture } from '../execution/fixtures/setup.test-fixture';
import type { FlowExecutionTestScope } from '../execution/fixtures/flow-test-scope.test-fixture';
import { ResourceFlowLogType } from '../dto/flow-log.dto';
import { FlowLogRecorderService } from '../logs/flow-log-recorder.service';
import { ResourceFlowsService } from '../resource-flows.service';
import { flowsOfResource } from '../named-flows.service';
import { EDIT_LEASE_MS, FlowEditRefusal, FlowEditSessionService, TEST_LISTEN_MS } from './flow-edit-session.service';

const STARTED = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;
const SET_HEALTH = ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET;
const SET_PAYLOAD = ResourceFlowNodeType.PROCESSING_SET_PAYLOAD;
const ada = { id: 1, username: 'ada', firstName: 'Ada', lastName: 'Lovelace' };
const bob = { id: 2, username: 'bob' };

/** Only the clock is faked: the database driver keeps its own timers. */
const fakeClock = (now: Date) =>
  jest.useFakeTimers({
    now,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'queueMicrotask',
      'hrtime',
      'performance',
    ],
  });

/**
 * Edit mode against a real PostgreSQL schema. "Instance A" and "instance B" are two API instances: their own stores and
 * services on the one shared database, as the lease lives on the flow row.
 */
describe('Flow edit mode (PostgreSQL)', () => {
  let source: DataSource;
  let resourceId: number;
  let flowId: number;
  let otherFlowId: number;
  const instance = () => {
    const leases = new TypeOrmFlowEditLeaseStore(source);
    const triggers = new TypeOrmFlowTriggerStore(source, undefined, leases);
    const graph = new TypeOrmFlowGraphStore(source);
    const rules = new ResourceFlowsService(graph, { find: async () => ({}) } as never, {} as never);
    const sessions = new FlowEditSessionService(leases, graph, rules, new EventEmitter2());
    return { leases, triggers, sessions };
  };
  const owner = () => flowsOfResource(resourceId);
  const ids = (nodes: Array<{ id: string }>) => nodes.map((node) => node.id).sort();

  beforeAll(async () => {
    source = await createTestDataSource();
    const resource = await source
      .getRepository(Resource)
      .save(source.getRepository(Resource).create({ name: 'Laser', type: ResourceType.Machine }));
    resourceId = resource.id;
    const flows = source.getRepository(Flow);
    const [flow, other] = await flows.save([
      flows.create({ name: 'Power', scope: 'resource', resourceId }),
      flows.create({ name: 'Display', scope: 'resource', resourceId }),
    ]);
    flowId = flow.id;
    otherFlowId = other.id;
    const nodes = source.getRepository(ResourceFlowNode);
    await nodes.save([
      nodes.create({ id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {}, resourceId, flowId }),
      nodes.create({
        id: 'other-start',
        type: STARTED,
        position: { x: 0, y: 0 },
        data: {},
        resourceId,
        flowId: otherFlowId,
      }),
    ]);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await source.query('UPDATE "flow" SET "editLeaseUntil" = NULL, "editLease" = NULL, "editTestDraft" = NULL');
  });

  afterAll(async () => {
    await closeTestDataSource(source);
  });

  it('pauses only the edited flow, for everyone, and ends the pause about a minute after the last renewal', async () => {
    const now = new Date('2026-12-20T14:00:00Z');
    fakeClock(now);
    const a = instance();
    const b = instance();

    await a.sessions.enter(owner(), flowId, ada);
    // Instance B drops the event for the paused flow; the other flow of the resource still runs.
    expect(ids(await b.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual(['other-start']);

    // A renewal 40 s later carries the pause on.
    jest.setSystemTime(new Date(now.getTime() + 40_000));
    await a.sessions.enter(owner(), flowId, ada);
    jest.setSystemTime(new Date(now.getTime() + 40_000 + EDIT_LEASE_MS - 1_000));
    expect(ids(await b.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual(['other-start']);

    // No renewal any more (tab closed, crash, restart): the flow runs again by itself.
    jest.setSystemTime(new Date(now.getTime() + 40_000 + EDIT_LEASE_MS + 1_000));
    expect(ids(await b.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual([
      'other-start',
      'saved-start',
    ]);
    expect((await b.sessions.status(owner(), flowId, bob.id)).lease).toBeNull();
  });

  it('lets one person edit at a time and refuses the others their pause, save and test', async () => {
    const a = instance();
    const b = instance();
    const session = await a.sessions.enter(owner(), flowId, ada);
    expect(session).toMatchObject({ isMine: true, lease: { holder: { userId: 1, displayName: 'Ada Lovelace' } } });

    const refusal = await b.sessions.enter(owner(), flowId, bob).catch((error) => error);
    expect(refusal).toBeInstanceOf(ConflictException);
    expect(refusal.getResponse()).toMatchObject({
      code: 'FLOW_EDITED_BY_OTHER',
      holder: { displayName: 'Ada Lovelace' },
    });
    await expect(b.sessions.assertMaySave(flowId, bob.id)).rejects.toBeInstanceOf(ConflictException);
    await expect(
      b.sessions.startTest(owner(), flowId, bob, { nodes: [], edges: [] }, async () => false),
    ).rejects.toBeInstanceOf(ConflictException);
    // Leaving as someone else changes nothing.
    await b.sessions.leave(owner(), flowId, bob.id);
    expect((await b.sessions.status(owner(), flowId, bob.id)).lease?.holder.userId).toBe(ada.id);

    await a.sessions.leave(owner(), flowId, ada.id);
    expect((await b.sessions.enter(owner(), flowId, bob)).isMine).toBe(true);
  });

  it('runs a test of the unsaved canvas once, on the first matching trigger of any instance', async () => {
    const a = instance();
    const b = instance();
    await a.sessions.enter(owner(), flowId, ada);
    const draft = {
      nodes: [
        { id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} },
        { id: 'new-step', type: SET_PAYLOAD, position: { x: 0, y: 100 }, data: { entries: [] } },
      ],
      edges: [{ id: 'e1', source: 'saved-start', target: 'new-step', sourceHandle: null, targetHandle: null }],
    };
    const { lease } = await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);
    const testId = lease?.test?.id as string;
    expect(lease?.test).toMatchObject({ targetNodeId: null, claimedAt: null });

    // While the test waits, the trigger of the tested canvas stands in for the saved one, on every instance.
    const found = await b.triggers.findTriggerNodesForResource(resourceId, STARTED);
    expect(found.map(({ id, testRunId }) => [id, testRunId ?? null]).sort()).toEqual([
      ['other-start', null],
      ['saved-start', testId],
    ]);

    expect(await b.leases.claimTest(flowId, testId, new Date())).toBe(true);
    expect(await a.leases.claimTest(flowId, testId, new Date())).toBe(false);
    // Claimed: the flow is paused again, nothing runs twice.
    expect(ids(await a.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual(['other-start']);
  });

  it('stops listening when the test runs out', async () => {
    const now = new Date('2026-12-20T15:00:00Z');
    fakeClock(now);
    const a = instance();
    await a.sessions.enter(owner(), flowId, ada);
    const draft = { nodes: [{ id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} }], edges: [] };
    await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);
    // The editor keeps its lease alive meanwhile.
    for (let minute = 1; minute <= 10; minute++) {
      jest.setSystemTime(new Date(now.getTime() + minute * 60_000 - 30_000));
      await a.sessions.enter(owner(), flowId, ada);
    }
    jest.setSystemTime(new Date(now.getTime() + TEST_LISTEN_MS + 1_000));
    expect(ids(await a.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual(['other-start']);
  });

  describe('Load input data', () => {
    let scope: FlowExecutionTestScope;

    beforeEach(() => {
      scope = {} as FlowExecutionTestScope;
      resetTestFixture(scope);
    });

    it('runs only the steps on the way to the chosen node, stops before it and records its input', async () => {
      const a = instance();
      const flowLogs = new FlowLogRecorderService();
      const executor = new ResourceFlowsExecutorService(
        a.triggers,
        flowLogs,
        scope.billingItems,
        scope.unitOfWork as never,
        scope.resourceHealthService,
        scope.variablesService,
        { time: (_n: string, fn: () => unknown) => fn() } as never,
        {
          timeFlow: <T>(_t: string, fn: () => Promise<T>) => fn(),
          timeNode: <T>(_n: string, fn: () => Promise<T>) => fn(),
        } as never,
        scope.operatingIntervals as never,
        scope.devices as never,
        a.leases,
      );
      executor.attachUsage(scope.resourceUsageService);

      await a.sessions.enter(owner(), flowId, ada);
      const draft: FlowCanvasInput = {
        nodes: [
          { id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} },
          {
            id: 'on-the-way',
            type: SET_PAYLOAD,
            position: { x: 0, y: 100 },
            data: { entries: [{ key: 'greeting', value: 'hello' }] },
          },
          {
            id: 'side-branch',
            type: SET_HEALTH,
            position: { x: 200, y: 100 },
            data: { status: 'unhealthy', reason: 'side branch ran', identifier: '' },
          },
          {
            id: 'chosen',
            type: SET_HEALTH,
            position: { x: 0, y: 200 },
            data: { status: 'unhealthy', reason: 'chosen node ran', identifier: '' },
          },
        ],
        edges: [
          { id: 'e1', source: 'saved-start', target: 'on-the-way', sourceHandle: null, targetHandle: null },
          { id: 'e2', source: 'saved-start', target: 'side-branch', sourceHandle: null, targetHandle: null },
          { id: 'e3', source: 'on-the-way', target: 'chosen', sourceHandle: null, targetHandle: null },
        ],
      };
      const { lease } = await a.sessions.startTest(
        owner(),
        flowId,
        ada,
        { ...draft, targetNodeId: 'chosen' } as never,
        async () => false,
      );

      await executor.runFlow(resourceId, STARTED, { event: { timestamp: '2026-12-20T14:02:00Z' } });

      expect(scope.resourceHealthService.reportHealth).not.toHaveBeenCalled();
      const logs = flowLogs.getLogs({ resourceId }).logs.filter((log) => log.testRunId === lease?.test?.id);
      const ran = logs.filter((log) => log.type === ResourceFlowLogType.NODE_PROCESSING_COMPLETED).map((l) => l.nodeId);
      expect(ran.sort()).toEqual(['on-the-way', 'saved-start']);
      const chosen = logs.find((log) => log.nodeId === 'chosen');
      expect(chosen?.type).toBe(ResourceFlowLogType.NODE_PROCESSING_STARTED);
      expect(JSON.parse(chosen?.payload as string)).toMatchObject({
        stoppedBeforeNode: true,
        input: { greeting: 'hello' },
      });
      expect(logs.some((log) => log.nodeId === 'side-branch')).toBe(false);
      // The other flow of the resource ran as usual, its saved version.
      const otherRun = flowLogs.getLogs({ resourceId }).logs.filter((log) => log.flowId === otherFlowId);
      expect(otherRun.map((log) => [log.nodeId, log.testRunId ?? null])).toContainEqual(['other-start', null]);
      expect((await a.leases.read(flowId, new Date()))?.test).toMatchObject({ failed: false });
    });

    it('refuses with a code the UI can translate when nothing leads to the chosen node', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      const draft: FlowCanvasInput = {
        nodes: [
          { id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} },
          { id: 'alone', type: SET_PAYLOAD, position: { x: 0, y: 100 }, data: { entries: [] } },
        ],
        edges: [],
      };

      const refusal = await a.sessions
        .startTest(owner(), flowId, ada, { ...draft, targetNodeId: 'alone' } as never, async () => false)
        .catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(BadRequestException);
      expect((refusal as BadRequestException).getResponse()).toMatchObject({
        code: FlowEditRefusal.TargetUnreachable,
      });
      expect((await a.leases.read(flowId, new Date()))?.test ?? null).toBeNull();
    });
  });
});
