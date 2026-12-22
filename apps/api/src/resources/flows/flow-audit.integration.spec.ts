import { createPostgresAuditService } from '../../database/adapters/audit/postgres-audit-service.test-fixture';
import {
  AuditLog,
  Flow,
  Resource,
  ResourceFlowNode,
  ResourceFlowVariable,
  Setting,
} from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceFlowVariableScope, ResourceType } from '@attraccess/application-models';
import { BadRequestException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { createTestAuditMetrics } from '../../database/adapters/audit/audit.test-fixture';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { SettingsStoreService } from '../../settings/settings-store.service';
import { DeviceFlowRig } from '../../devices/testing/device-flow-rig.test-fixture';
import { ResourceFlowSaveDto } from './dto/index';
import { startToDeviceCanvas, testActor } from '../../database/adapters/flows/flow-canvas-database.test-fixture';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import { TypeOrmFlowGraphStore } from '../../database/adapters/flows/typeorm-flow-graph.store';
import { TypeOrmFlowResourceDirectory } from '../../database/adapters/flows/typeorm-flow-resource-directory';
import { TypeOrmFlowVariableStore } from '../../database/adapters/flows/typeorm-flow-variable.store';
import { flowsOfResource, GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';
import { ResourceFlowsService } from './resource-flows.service';
import { ResourceFlowVariablesService } from './variables/resource-flow-variables.service';
import { TypeOrmSettingsRows } from '../../database/adapters/settings/typeorm-settings-rows';
import { createTestDataSource, closeTestDataSource } from '../../test-utils/test-database';
import { noFlowEditSessions } from './edit-session/no-edit-mode.test-fixture';

const T = ResourceFlowNodeType;
const tokenActor = auditActorOf({ id: 3, authenticationMethod: 'api-token', apiTokenId: 12 });

/** A chain of device actions whose data alone is far above the audit limit. */
function largeCanvas(nodeCount: number): ResourceFlowSaveDto {
  return {
    nodes: Array.from({ length: nodeCount }, (_, i) => ({
      id: `big-${i}`,
      type: T.OUTPUT_DEVICE_CONTROL,
      position: { x: i * 10, y: 0 },
      data: { provider: 'fake', deviceId: 'plug', parts: ['main'], action: 'dim', arg_note: 'p'.repeat(500) },
    })),
    edges: Array.from({ length: nodeCount - 1 }, (_, i) => ({
      id: `big-edge-${i}`,
      source: `big-${i}`,
      sourceHandle: 'output',
      target: `big-${i + 1}`,
      targetHandle: 'input',
    })),
  };
}

/**
 * The flow services against a migrated database and the real audit storage: rows are written by AuditService
 * through the caller's transaction (canvas saves, flow deletion) or its own connection, and read back as stored.
 */
describe('flow audit rows in migrated storage', () => {
  jest.setTimeout(60_000);
  let directory: string;
  let source: DataSource;
  let audit: AuditService;
  let resourceFlows: ResourceFlowsService;
  let namedFlows: NamedFlowsService;
  let resourceFlow: Flow;
  let variables: ResourceFlowVariablesService;
  let resource: Resource;
  let flow: Flow;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'flow-audit-'));
    source = await createTestDataSource();
    const store = new SettingsStoreService(TypeOrmSettingsRows.forRepository(source.getRepository(Setting)), null);
    await store.setPlainSetting('audit', 'domains', JSON.stringify(['resource']));
    audit = createPostgresAuditService(source, store, createTestAuditMetrics());
    await audit.onModuleInit();
    const graph = new TypeOrmFlowGraphStore(source, unitOfWorkFor(source), audit);
    const resourceDirectory = new TypeOrmFlowResourceDirectory(source);
    resourceFlows = new ResourceFlowsService(graph, resourceDirectory, new DeviceFlowRig().schemas);
    namedFlows = new NamedFlowsService(
      graph,
      resourceFlows,
      audit,
      resourceDirectory,
      new EventEmitter2(),
      {} as never,
      noFlowEditSessions(),
    );
    variables = new ResourceFlowVariablesService(new TypeOrmFlowVariableStore(source), new EventEmitter2(), audit);
  });

  afterAll(async () => {
    await audit?.onModuleDestroy();
    await closeTestDataSource(source);
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await source.getRepository(AuditLog).clear();
    const resources = source.getRepository(Resource);
    resource = await resources.save(resources.create({ name: 'Laser', type: ResourceType.Machine }));
    const flows = source.getRepository(Flow);
    flow = await flows.save(flows.create({ name: 'Notify', enabled: true, scope: 'global' }));
    resourceFlow = await flows.save(
      flows.create({ name: 'Main flow', enabled: true, scope: 'resource', resourceId: resource.id }),
    );
  });

  afterEach(() => jest.restoreAllMocks());

  const saveResourceCanvas = (canvas: ResourceFlowSaveDto, actor: Parameters<NamedFlowsService['saveCanvas']>[3]) =>
    namedFlows.saveCanvas(flowsOfResource(resource.id), resourceFlow.id, canvas, actor);
  const rows = () => source.getRepository(AuditLog).find({ order: { id: 'ASC' } });
  const storedSizes = async () =>
    (await source.query('SELECT octet_length("details"::text) AS size FROM "audit_log" ORDER BY "id"')).map(
      ({ size }: { size: number }) => size,
    );
  const resourceNodeIds = async () =>
    (
      await source.getRepository(ResourceFlowNode).find({ where: { resourceId: resource.id }, order: { id: 'ASC' } })
    ).map(({ id }) => id);

  describe('resource flow canvas', () => {
    it('stores a 200-node canvas and then its removal, with the actor and bounded details', async () => {
      await saveResourceCanvas(largeCanvas(200), tokenActor);
      await saveResourceCanvas({ nodes: [], edges: [] }, testActor);

      const [added, emptied] = await rows();
      expect(added).toMatchObject({
        domain: 'resource',
        action: 'resource_flow.updated',
        actorId: 3,
        authenticationMethod: 'api-token',
        apiTokenId: 12,
        subjectType: 'resource',
        subjectId: resource.id,
        outcome: 'succeeded',
        details: expect.objectContaining({ 'after.nodeCount': 200, addedNodeCount: 200, addedEdgeCount: 199 }),
      });
      expect(emptied).toMatchObject({
        action: 'resource_flow.updated',
        actorId: 7,
        authenticationMethod: 'session',
        apiTokenId: null,
        subjectType: 'resource',
        subjectId: resource.id,
        details: expect.objectContaining({
          'before.nodeCount': 200,
          'before.edgeCount': 199,
          'after.nodeCount': 0,
          removedNodeCount: 200,
          removedEdgeCount: 199,
          snapshotDetail: 'omitted',
        }),
      });
      expect(JSON.parse(emptied.details.removedNodes as string).length).toBeLessThan(200);
      for (const size of await storedSizes()) expect(size).toBeLessThanOrEqual(4096);
      expect(await resourceNodeIds()).toEqual([]);
    });

    it('stores a rebuildable snapshot when a small canvas is emptied', async () => {
      await saveResourceCanvas(startToDeviceCanvas('r'), testActor);
      await saveResourceCanvas({ nodes: [], edges: [] }, testActor);

      const emptied = (await rows())[1];
      expect(emptied.details.snapshotDetail).toBe('full');
      const snapshot = JSON.parse(emptied.details['before.snapshot'] as string);
      expect(snapshot.nodes.map((node: { id: string }) => node.id).sort()).toEqual(['r-device', 'r-start']);
      expect(snapshot.edges).toEqual([
        { id: 'r-edge', source: 'r-start', target: 'r-device', sourceHandle: 'output', targetHandle: 'input' },
      ]);
    });

    it('stores nothing for a save that does not change the canvas', async () => {
      await saveResourceCanvas(startToDeviceCanvas('r'), testActor);
      await saveResourceCanvas(startToDeviceCanvas('r'), testActor);
      expect(await rows()).toHaveLength(1);
    });

    it('stores no row and keeps the canvas when the ids belong to another flow', async () => {
      await namedFlows.saveCanvas(GLOBAL_FLOWS, flow.id, startToDeviceCanvas(`g${flow.id}`), testActor);
      await saveResourceCanvas(startToDeviceCanvas(`r${resource.id}`), testActor);
      const before = await rows();

      await expect(saveResourceCanvas(startToDeviceCanvas(`g${flow.id}`), testActor)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(await rows()).toEqual(before);
      expect(await resourceNodeIds()).toEqual([`r${resource.id}-device`, `r${resource.id}-start`]);
    });

    it('rolls the recorded row back with the canvas when a later step of the save fails', async () => {
      await saveResourceCanvas(startToDeviceCanvas(`r${resource.id}`), testActor);
      const before = await rows();
      const recordInTransaction = audit.record.bind(audit);
      const record = jest.spyOn(audit, 'record');
      // The audit row is the last write of the unit; failing right after it must roll it back too.
      record.mockImplementationOnce(async (...args) => {
        await recordInTransaction(...args);
        throw new Error('later step failed');
      });

      await expect(saveResourceCanvas({ nodes: [], edges: [] }, testActor)).rejects.toThrow('later step failed');

      // The row was written inside the transaction, then rolled back with it.
      expect(record).toHaveBeenCalledTimes(1);
      expect(await rows()).toEqual(before);
      expect(await resourceNodeIds()).toEqual([`r${resource.id}-device`, `r${resource.id}-start`]);
    });
  });

  describe('global flows', () => {
    const flowRow = (action: string, subjectId: number, details: object) => ({
      domain: 'resource',
      action,
      actorId: 7,
      authenticationMethod: 'session',
      subjectType: 'flow',
      subjectId,
      details: expect.objectContaining(details),
    });

    it('stores create, update, canvas save and delete with the flow subject and name', async () => {
      const created = await namedFlows.create(GLOBAL_FLOWS, { name: 'Door bell', description: 'rings' }, testActor);
      await namedFlows.update(GLOBAL_FLOWS, created.id, { name: 'Door chime' }, testActor);
      await namedFlows.saveCanvas(GLOBAL_FLOWS, created.id, startToDeviceCanvas(`d${created.id}`), testActor);
      await namedFlows.delete(GLOBAL_FLOWS, created.id, testActor);

      const stored = await rows();
      expect(stored).toEqual([
        expect.objectContaining(
          flowRow('flow.created', created.id, { 'after.name': 'Door bell', 'after.description': 'rings' }),
        ),
        expect.objectContaining(
          flowRow('flow.updated', created.id, {
            flowName: 'Door chime',
            'before.name': 'Door bell',
            'after.name': 'Door chime',
            changedFields: '["name"]',
          }),
        ),
        expect.objectContaining(
          flowRow('flow.canvas_updated', created.id, { flowName: 'Door chime', 'after.nodeCount': 2 }),
        ),
        expect.objectContaining(
          flowRow('flow.deleted', created.id, {
            'before.name': 'Door chime',
            'before.enabled': 1,
            'before.nodeCount': 2,
            'before.edgeCount': 1,
            snapshotDetail: 'full',
          }),
        ),
      ]);
      const snapshot = JSON.parse(stored[3].details['before.snapshot'] as string);
      expect(snapshot.nodes.map((node: { id: string }) => node.id).sort()).toEqual([
        `d${created.id}-device`,
        `d${created.id}-start`,
      ]);
      // The canvas went with the flow.
      expect(await source.getRepository(ResourceFlowNode).count({ where: { flowId: created.id } })).toBe(0);
    });
  });

  describe('flow variables', () => {
    const { RESOURCE, GLOBAL, FLOW } = ResourceFlowVariableScope;
    const variableRow = (action: string, details: object) =>
      expect.objectContaining({
        domain: 'resource',
        action,
        actorId: 7,
        subjectType: 'resource',
        subjectId: resource.id,
        details: expect.objectContaining(details),
      });
    const storedVariables = (scope: ResourceFlowVariableScope) =>
      source.getRepository(ResourceFlowVariable).find({ where: { scope } });
    const resourceOwner = () => ({ resourceId: resource.id, flowId: null });
    const from = () => ({ resourceId: resource.id, globalFlowId: null, flowId: null });
    const editor = () => ({ actor: testActor, resourceId: resource.id, flow: { id: flow.id, name: flow.name } });

    it('stores a resource variable set and delete, and nothing for an unchanged set or a missing key', async () => {
      await variables.set(RESOURCE, resourceOwner(), 'mode', 'on', from(), editor());
      await variables.set(RESOURCE, resourceOwner(), 'mode', 'on', from(), editor());
      await variables.delete(RESOURCE, resourceOwner(), 'mode', editor());
      await variables.delete(RESOURCE, resourceOwner(), 'mode', editor());

      expect(await rows()).toEqual([
        variableRow('flow_variable.set', {
          scope: 'resource',
          key: 'mode',
          flowId: flow.id,
          flowName: flow.name,
          'after.value': '"on"',
        }),
        variableRow('flow_variable.deleted', { scope: 'resource', key: 'mode', 'before.value': '"on"' }),
      ]);
    });

    it('deletes a global variable and stores one row, and nothing for a missing key', async () => {
      const key = `threshold-${resource.id}`;
      await variables.set(GLOBAL, resourceOwner(), key, 5, from(), editor());
      await variables.set(GLOBAL, resourceOwner(), key, 5, from(), editor());
      expect((await storedVariables(GLOBAL)).filter((row) => row.key === key)).toEqual([
        expect.objectContaining({ resourceId: null, flowId: null }),
      ]);

      await variables.delete(GLOBAL, resourceOwner(), key, editor());
      await variables.delete(GLOBAL, resourceOwner(), key, editor());

      expect((await storedVariables(GLOBAL)).filter((row) => row.key === key)).toEqual([]);
      expect(await rows()).toEqual([
        variableRow('flow_variable.set', { scope: 'global', key, 'after.value': '5' }),
        variableRow('flow_variable.deleted', { scope: 'global', key, 'before.value': '5' }),
      ]);
    });

    it('records a flow variable with the flow it belongs to', async () => {
      const owner = { resourceId: null, flowId: flow.id };
      await variables.set(FLOW, owner, 'step', 2, from(), editor());
      await variables.delete(FLOW, owner, 'step', editor());

      expect(await rows()).toEqual([
        variableRow('flow_variable.set', {
          scope: 'flow',
          key: 'step',
          flowId: flow.id,
          flowName: flow.name,
          'after.value': '2',
        }),
        variableRow('flow_variable.deleted', { scope: 'flow', key: 'step', flowId: flow.id, 'before.value': '2' }),
      ]);
    });

    it('stores nothing for a write by a flow (no actor)', async () => {
      await variables.set(RESOURCE, resourceOwner(), 'counter', 1, { ...from(), flowId: flow.id });
      await variables.delete(RESOURCE, resourceOwner(), 'counter');
      expect(await rows()).toEqual([]);
    });
  });
});
