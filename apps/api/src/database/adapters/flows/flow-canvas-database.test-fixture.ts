import type { AuditActor } from '../../../audit/recorder/audit-event';
import { Flow, Resource, ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import { EncryptionService } from '../../../encryption/encryption.service';
import { ResourceFlowSaveDto } from '../../../resources/flows/dto/index';
import { NamedFlowsService } from '../../../resources/flows/named-flows.service';
import { ResourceFlowsService } from '../../../resources/flows/resource-flows.service';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TypeOrmFlowGraphStore } from './typeorm-flow-graph.store';
import { TypeOrmFlowResourceDirectory } from './typeorm-flow-resource-directory';
import { FlowEditSessionService } from '../../../resources/flows/edit-session/flow-edit-session.service';
import { TypeOrmFlowEditLeaseStore } from './typeorm-flow-edit-lease.store';

/**
 * A real PostgreSQL database (a private copy of the migrated template) with one machine, its flow and one global flow.
 * `source.destroy()` also drops the database.
 */
export async function openFlowCanvasDatabase() {
  const source = await createTestDataSource();
  const destroy = source.destroy.bind(source);
  source.destroy = async () => {
    source.destroy = destroy;
    await closeTestDataSource(source);
  };
  const flows = source.getRepository(Flow);
  const nodes = source.getRepository(ResourceFlowNode);
  const edges = source.getRepository(ResourceFlowEdge);
  const resources = source.getRepository(Resource);
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const graph = new TypeOrmFlowGraphStore(source, unitOfWorkFor(source), audit as never);
  const directory = new TypeOrmFlowResourceDirectory(source);
  const resourceFlows = new ResourceFlowsService(graph, directory, new DeviceFlowRig().schemas);
  const encryption = new EncryptionService(
    new ConfigService({ app: { AUTH_SESSION_SECRET: 'the secret of the flow tests' } }),
  );
  const namedFlows = new NamedFlowsService(
    graph,
    resourceFlows,
    audit as never,
    directory,
    new EventEmitter2(),
    encryption,
    new FlowEditSessionService(new TypeOrmFlowEditLeaseStore(source), graph, resourceFlows, new EventEmitter2()),
  );
  const resource = await resources.save(resources.create({ name: 'Laser', type: ResourceType.Machine }));
  const flow = await flows.save(flows.create({ name: 'Notify', enabled: true, scope: 'global' }));
  const resourceFlow = await flows.save(
    flows.create({ name: 'Main flow', enabled: true, scope: 'resource', resourceId: resource.id }),
  );
  return {
    source,
    graph,
    flows,
    nodes,
    edges,
    resource,
    flow,
    resourceFlow,
    resourceFlows,
    namedFlows,
    audit,
    encryption,
  };
}

/** The signed-in user of a canvas save. */
export const testActor: AuditActor = { id: 7, authenticationMethod: 'session' };

/** A start trigger wired to a device action; ids are prefixed so two canvases can share or avoid ids. */
export function startToDeviceCanvas(prefix: string): ResourceFlowSaveDto {
  const position = { x: 0, y: 0 };
  return {
    nodes: [
      { id: `${prefix}-start`, type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, position, data: {} },
      {
        id: `${prefix}-device`,
        type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
        position,
        data: { provider: 'fake', deviceId: 'plug', parts: ['main'], action: 'on' },
      },
    ],
    edges: [
      {
        id: `${prefix}-edge`,
        source: `${prefix}-start`,
        sourceHandle: 'output',
        target: `${prefix}-device`,
        targetHandle: 'input',
      },
    ],
  };
}
