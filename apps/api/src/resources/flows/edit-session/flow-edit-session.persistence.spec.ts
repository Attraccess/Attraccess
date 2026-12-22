import { Flow, Resource, ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType, type FlowCanvasInput } from '@attraccess/application-models';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import { TypeOrmFlowResourceDirectory } from '../../../database/adapters/flows/typeorm-flow-resource-directory';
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
import { ResourceFlowChangedEvent } from '../events/resource-flow-changed.event';
import { FlowLogRecorderService } from '../logs/flow-log-recorder.service';
import { ResourceFlowsService } from '../resource-flows.service';
import { flowsOfResource, NamedFlowsService } from '../named-flows.service';
import { EDIT_LEASE_MS, FlowEditRefusal, FlowEditSessionService, TEST_LISTEN_MS } from './flow-edit-session.service';

const STARTED = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;
const SET_HEALTH = ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET;
const SET_PAYLOAD = ResourceFlowNodeType.PROCESSING_SET_PAYLOAD;
const STOPPED = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED;
const LINK_IN = ResourceFlowNodeType.LINK_IN;
const LINK_OUT = ResourceFlowNodeType.LINK_OUT;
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
    const triggers = new TypeOrmFlowTriggerStore(source, leases);
    const graph = new TypeOrmFlowGraphStore(source);
    const rules = new ResourceFlowsService(graph, { find: async () => ({}) } as never, {} as never);
    const sessions = new FlowEditSessionService(leases, graph, rules, new EventEmitter2());
    return { leases, triggers, sessions };
  };
  const owner = () => flowsOfResource(resourceId);
  /** The flow runner of an instance, on the spec's fakes for everything but the flows themselves. */
  const executorOf = (on: ReturnType<typeof instance>, scope: FlowExecutionTestScope, events?: EventEmitter2) => {
    const flowLogs = new FlowLogRecorderService();
    const executor = new ResourceFlowsExecutorService(
      on.triggers,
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
      on.leases,
      events,
    );
    executor.attachUsage(scope.resourceUsageService);
    return { flowLogs, executor };
  };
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
      const { flowLogs, executor } = executorOf(a, scope);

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
      // The flag leads, so it survives when a long input is cut off at the end.
      expect(chosen?.payload?.startsWith('{"stoppedBeforeNode":true,')).toBe(true);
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

    it('refuses the same way when only steps without a trigger lead to the chosen node', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      const draft: FlowCanvasInput = {
        nodes: [
          { id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} },
          { id: 'loose-step', type: SET_PAYLOAD, position: { x: 200, y: 0 }, data: { entries: [] } },
          { id: 'chosen', type: SET_PAYLOAD, position: { x: 200, y: 100 }, data: { entries: [] } },
        ],
        edges: [{ id: 'e1', source: 'loose-step', target: 'chosen', sourceHandle: null, targetHandle: null }],
      };

      const refusal = await a.sessions
        .startTest(owner(), flowId, ada, { ...draft, targetNodeId: 'chosen' } as never, async () => false)
        .catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(BadRequestException);
      expect((refusal as BadRequestException).getResponse()).toMatchObject({
        code: FlowEditRefusal.TargetUnreachable,
      });
    });
  });

  describe('the canvas of a test', () => {
    it("may not take the node id of another flow, as it would stand in for that flow's node", async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      const draft = { nodes: [{ id: 'other-start', type: STARTED, position: { x: 0, y: 0 }, data: {} }], edges: [] };

      const refusal = await a.sessions
        .startTest(owner(), flowId, ada, draft, async () => false)
        .catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(BadRequestException);
      expect((refusal as BadRequestException).getResponse()).toMatchObject({ nodeIds: ['other-start'] });
      expect((await a.leases.read(flowId, new Date()))?.test ?? null).toBeNull();
      // The other flow's trigger is still its own.
      expect(ids(await a.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual(['other-start']);
    });

    it('may not hold a node type nobody offers', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      const draft = {
        nodes: [{ id: 'saved-start', type: 'plugin.gone.trigger', position: { x: 0, y: 0 }, data: {} }],
        edges: [],
      };

      await expect(a.sessions.startTest(owner(), flowId, ada, draft, async () => false)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('waits on other instances at most a second after it ended, and never runs then', async () => {
      const now = new Date('2026-12-20T16:00:00Z');
      fakeClock(now);
      const a = instance();
      const b = instance();
      await a.sessions.enter(owner(), flowId, ada);
      const draft = { nodes: [{ id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} }], edges: [] };
      const { lease } = await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);
      const tested = (nodes: Array<{ testRunId?: string }>) => nodes.some((node) => node.testRunId === lease?.test?.id);
      expect(tested(await b.triggers.findTriggerNodesForResource(resourceId, STARTED))).toBe(true);

      await a.sessions.cancelTest(owner(), flowId, ada.id);
      // Instance A reads anew after its own change; B may still answer from its last read.
      expect(tested(await a.triggers.findTriggerNodesForResource(resourceId, STARTED))).toBe(false);
      jest.setSystemTime(new Date(now.getTime() + 500));
      expect(await b.leases.claimTest(flowId, lease?.test?.id as string, new Date())).toBe(false);
      jest.setSystemTime(new Date(now.getTime() + 1_500));
      expect(tested(await b.triggers.findTriggerNodesForResource(resourceId, STARTED))).toBe(false);
    });
  });

  describe('the buttons of a waiting test', () => {
    let scope: FlowExecutionTestScope;
    let otherResourceId: number;
    const draft = {
      nodes: [
        {
          id: 'test-button',
          type: ResourceFlowNodeType.INPUT_BUTTON,
          position: { x: 10, y: 20 },
          data: { label: 'Try it', note: 'not for the button list' },
        },
      ],
      edges: [],
    };

    beforeAll(async () => {
      const resources = source.getRepository(Resource);
      otherResourceId = (await resources.save(resources.create({ name: 'Lathe', type: ResourceType.Machine }))).id;
    });

    beforeEach(() => {
      scope = {} as FlowExecutionTestScope;
      resetTestFixture(scope);
    });

    it('are listed and pressed on their resource only, without the test marking or other data', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);

      expect(await a.triggers.findButtons([resourceId, otherResourceId])).toEqual([
        {
          id: 'test-button',
          type: ResourceFlowNodeType.INPUT_BUTTON,
          position: { x: 10, y: 20 },
          data: { label: 'Try it' },
          createdAt: expect.any(Date),
          updatedAt: expect.any(Date),
          resourceId,
          flowId,
        },
      ]);
      expect(await a.triggers.findButtons([otherResourceId])).toEqual([]);
      expect((await a.triggers.findButton(resourceId, 'test-button'))?.testRunId).toEqual(expect.any(String));
      expect(await a.triggers.findButton(otherResourceId, 'test-button')).toBeNull();
    });

    it('are gone once the test is claimed; claim and end each tell the resource page and readers', async () => {
      const a = instance();
      const events = new EventEmitter2();
      const emit = jest.spyOn(events, 'emit');
      const { executor } = executorOf(a, scope, events);
      await a.sessions.enter(owner(), flowId, ada);
      await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);
      const button = await a.triggers.findButton(resourceId, 'test-button');

      await executor.startFlow(button as NonNullable<typeof button>, { payload: {} });

      expect(emit.mock.calls).toEqual([
        [ResourceFlowChangedEvent.EVENT_NAME, new ResourceFlowChangedEvent(resourceId)],
        [ResourceFlowChangedEvent.EVENT_NAME, new ResourceFlowChangedEvent(resourceId)],
      ]);
      expect((await a.leases.read(flowId, new Date()))?.test).toMatchObject({ failed: false });
      expect(await a.triggers.findButtons([resourceId])).toEqual([]);
      expect(await a.triggers.findButton(resourceId, 'test-button')).toBeNull();
    });

    it('are gone once the test stopped listening', async () => {
      const now = new Date('2026-12-20T21:00:00Z');
      fakeClock(now);
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);
      // The editor keeps its lease alive meanwhile.
      for (let minute = 1; minute <= 10; minute++) {
        jest.setSystemTime(new Date(now.getTime() + minute * 60_000 - 30_000));
        await a.sessions.renew(owner(), flowId, ada.id);
      }

      jest.setSystemTime(new Date(now.getTime() + TEST_LISTEN_MS + 1_000));

      expect(await a.triggers.findButtons([resourceId])).toEqual([]);
      expect(await a.triggers.findButton(resourceId, 'test-button')).toBeNull();
    });
  });

  describe('renewing the lease (heartbeat)', () => {
    it('extends the own lease and keeps its start', async () => {
      const now = new Date('2026-12-20T17:00:00Z');
      fakeClock(now);
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      jest.setSystemTime(new Date(now.getTime() + 20_000));

      const { lease, isMine } = await a.sessions.renew(owner(), flowId, ada.id);

      expect(isMine).toBe(true);
      expect(lease).toMatchObject({
        startedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 20_000 + EDIT_LEASE_MS).toISOString(),
      });
    });

    it('is refused after Save or Stop editing ended the lease, and pauses nothing', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      await a.sessions.leave(owner(), flowId, ada.id);

      const refusal = await a.sessions.renew(owner(), flowId, ada.id).catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(ConflictException);
      expect((refusal as ConflictException).getResponse()).toMatchObject({ code: FlowEditRefusal.NotEditing });
      expect(await a.leases.read(flowId, new Date())).toBeNull();
      expect(ids(await a.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual([
        'other-start',
        'saved-start',
      ]);
    });

    it('refuses a renewal after the lease ran out; nothing is paused and the test is not armed', async () => {
      const now = new Date('2026-12-20T18:00:00Z');
      fakeClock(now);
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      const draft = { nodes: [{ id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} }], edges: [] };
      await a.sessions.startTest(owner(), flowId, ada, draft, async () => false);
      jest.setSystemTime(new Date(now.getTime() + EDIT_LEASE_MS + 5_000));
      expect(await a.leases.read(flowId, new Date())).toBeNull();

      const refusal = await a.sessions.renew(owner(), flowId, ada.id).catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(ConflictException);
      expect((refusal as ConflictException).getResponse()).toMatchObject({ code: FlowEditRefusal.NotEditing });
      expect(await a.leases.read(flowId, new Date())).toBeNull();
      expect(await a.leases.armedTests(new Date())).toEqual([]);
      const found = await a.triggers.findTriggerNodesForResource(resourceId, STARTED);
      expect(found.map(({ id, testRunId }) => [id, testRunId ?? null]).sort()).toEqual([
        ['other-start', null],
        ['saved-start', null],
      ]);
      // The lapsed lease is cleared from the row, its test's canvas with it.
      const row = await source.getRepository(Flow).findOneOrFail({
        select: { id: true, editLease: true, editTestDraft: true },
        where: { id: flowId },
      });
      expect([row.editLease, row.editTestDraft]).toEqual([null, null]);
      // A later renewal is refused the same way, and entering anew starts a fresh lease without the old test.
      await expect(a.sessions.renew(owner(), flowId, ada.id)).rejects.toBeInstanceOf(ConflictException);
      const { lease } = await a.sessions.enter(owner(), flowId, ada);
      expect(lease).toMatchObject({ startedAt: new Date().toISOString(), test: null });
    });

    it('is refused while someone else holds the flow, also after the own lease ran out', async () => {
      const now = new Date('2026-12-20T19:00:00Z');
      fakeClock(now);
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);

      await expect(a.sessions.renew(owner(), flowId, bob.id)).rejects.toBeInstanceOf(ConflictException);

      jest.setSystemTime(new Date(now.getTime() + EDIT_LEASE_MS + 5_000));
      await a.sessions.enter(owner(), flowId, bob);
      const refusal = await a.sessions.renew(owner(), flowId, ada.id).catch((error: unknown) => error);
      expect((refusal as ConflictException).getResponse()).toMatchObject({ code: FlowEditRefusal.NotEditing });
      expect((await a.sessions.status(owner(), flowId, ada.id)).lease?.holder.userId).toBe(bob.id);
    });
  });

  describe('saving through the flows service', () => {
    const save = (sessions: FlowEditSessionService, actorId: number | null) => {
      const graph = new TypeOrmFlowGraphStore(source, unitOfWorkFor(source), {
        record: async () => ({ status: 'recorded' }),
      } as never);
      const directory = new TypeOrmFlowResourceDirectory(source);
      const rules = new ResourceFlowsService(graph, directory, {} as never);
      const flows = new NamedFlowsService(
        graph,
        rules,
        { record: async () => ({ status: 'recorded' }) } as never,
        directory,
        new EventEmitter2(),
        {} as never,
        sessions,
      );
      const canvas = {
        nodes: [{ id: 'saved-start', type: STARTED, position: { x: 0, y: 0 }, data: {} }],
        edges: [],
      };
      return flows.saveCanvas(owner(), flowId, canvas as never, { id: actorId, authenticationMethod: 'session' });
    };

    it('refuses the save of someone who does not hold the lease', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);

      const refusal = await save(a.sessions, bob.id).catch((error: unknown) => error);

      expect(refusal).toBeInstanceOf(ConflictException);
      expect((refusal as ConflictException).getResponse()).toMatchObject({ code: FlowEditRefusal.EditedByOther });
      expect((await a.leases.read(flowId, new Date()))?.holder.userId).toBe(ada.id);
    });

    it("ends the holder's edit mode, so the saved trigger runs again", async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);

      await save(a.sessions, ada.id);

      expect(await a.leases.read(flowId, new Date())).toBeNull();
      expect(ids(await a.triggers.findTriggerNodesForResource(resourceId, STARTED))).toEqual([
        'other-start',
        'saved-start',
      ]);
    });

    it('ends an own lease that ran out, so a late renewal cannot pause the flow again', async () => {
      const now = new Date('2026-12-20T20:00:00Z');
      fakeClock(now);
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);
      jest.setSystemTime(new Date(now.getTime() + EDIT_LEASE_MS + 5_000));

      await save(a.sessions, ada.id);

      const refusal = await a.sessions.renew(owner(), flowId, ada.id).catch((error: unknown) => error);
      expect((refusal as ConflictException).getResponse()).toMatchObject({ code: FlowEditRefusal.NotEditing });
      expect(await a.leases.read(flowId, new Date())).toBeNull();
    });

    it('lets a save without a user (scripts) through, and leaves the lease alone', async () => {
      const a = instance();
      await a.sessions.enter(owner(), flowId, ada);

      await expect(save(a.sessions, null)).resolves.toMatchObject({
        nodes: [expect.objectContaining({ id: 'saved-start' })],
      });
      expect((await a.leases.read(flowId, new Date()))?.holder.userId).toBe(ada.id);
    });
  });

  describe('"Send to flow" into a paused flow', () => {
    let scope: FlowExecutionTestScope;
    let drillId: number;
    let senderFlowId: number;
    let receiverFlowId: number;
    let globalSenderFlowId: number;
    const drill = () => flowsOfResource(drillId);

    beforeAll(async () => {
      const resources = source.getRepository(Resource);
      drillId = (await resources.save(resources.create({ name: 'Drill', type: ResourceType.Machine }))).id;
      const flows = source.getRepository(Flow);
      const [sender, receiver, globalSender] = await flows.save([
        flows.create({ name: 'Sender', scope: 'resource', resourceId: drillId }),
        flows.create({ name: 'Receiver', scope: 'resource', resourceId: drillId }),
        flows.create({ name: 'Global sender', scope: 'global', resourceId: null }),
      ]);
      senderFlowId = sender.id;
      receiverFlowId = receiver.id;
      globalSenderFlowId = globalSender.id;
      const at = { x: 0, y: 0 };
      const nodes = source.getRepository(ResourceFlowNode);
      await nodes.save([
        nodes.create({
          id: 'send-start',
          type: STARTED,
          position: at,
          data: {},
          resourceId: drillId,
          flowId: sender.id,
        }),
        nodes.create({
          id: 'send-by-id',
          type: LINK_OUT,
          position: at,
          data: { mode: 'fixed', targets: [{ flowId: receiver.id, nodeId: 'receive' }] },
          resourceId: drillId,
          flowId: sender.id,
        }),
        nodes.create({
          id: 'receive',
          type: LINK_IN,
          position: at,
          data: { name: 'inbox' },
          resourceId: drillId,
          flowId: receiver.id,
        }),
        nodes.create({
          id: 'global-stop',
          type: STOPPED,
          position: at,
          data: {},
          resourceId: null,
          flowId: globalSender.id,
        }),
        nodes.create({
          id: 'send-by-name',
          type: LINK_OUT,
          position: at,
          data: { mode: 'byName', name: 'inbox' },
          resourceId: null,
          flowId: globalSender.id,
        }),
      ]);
      const edges = source.getRepository(ResourceFlowEdge);
      await edges.save([
        edges.create({
          id: 'send-e1',
          source: 'send-start',
          target: 'send-by-id',
          resourceId: drillId,
          flowId: sender.id,
        }),
        edges.create({
          id: 'send-e2',
          source: 'global-stop',
          target: 'send-by-name',
          resourceId: null,
          flowId: globalSender.id,
        }),
      ]);
    });

    beforeEach(() => {
      scope = {} as FlowExecutionTestScope;
      resetTestFixture(scope);
    });

    const run = async (trigger: typeof STARTED | typeof STOPPED) => {
      const { flowLogs, executor } = executorOf(instance(), scope);
      flowLogs.keepAlive({ resourceId: drillId });
      flowLogs.keepAlive({ resourceId: null });
      await executor.runFlow(drillId, trigger, { event: { timestamp: '2026-12-20T14:02:00Z' } });
      return [...flowLogs.getLogs({ resourceId: drillId }).logs, ...flowLogs.getLogs({ resourceId: null }).logs];
    };
    const received = (logs: Awaited<ReturnType<typeof run>>) => logs.some((log) => log.flowId === receiverFlowId);
    const completed = (logs: Awaited<ReturnType<typeof run>>, flow: number) =>
      logs.some((log) => log.flowId === flow && log.type === ResourceFlowLogType.FLOW_COMPLETED) &&
      !logs.some((log) => log.flowId === flow && log.type === ResourceFlowLogType.NODE_PROCESSING_FAILED);
    const warned = (logs: Awaited<ReturnType<typeof run>>, nodeId: string) =>
      logs.some((log) => log.nodeId === nodeId && log.type === ResourceFlowLogType.NODE_WARNING);

    it('reaches the receiver while nobody edits its flow', async () => {
      expect(received(await run(STARTED))).toBe(true);
      expect(received(await run(STOPPED))).toBe(true);
    });

    it('leaves out a receiver picked by id while its flow is edited; the sender completes', async () => {
      await instance().sessions.enter(drill(), receiverFlowId, ada);

      const logs = await run(STARTED);

      expect(received(logs)).toBe(false);
      expect(completed(logs, senderFlowId)).toBe(true);
      expect(warned(logs, 'send-by-id')).toBe(true);
    });

    it('leaves out a receiver found by name while its flow is edited; the sender completes', async () => {
      await instance().sessions.enter(drill(), receiverFlowId, ada);

      const logs = await run(STOPPED);

      expect(received(logs)).toBe(false);
      expect(completed(logs, globalSenderFlowId)).toBe(true);
      expect(warned(logs, 'send-by-name')).toBe(true);
    });
  });
});
