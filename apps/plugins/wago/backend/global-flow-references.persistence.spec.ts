import {
  type PluginContext,
  type PluginFlowNodeQuery,
  type PluginFlowNodeReference,
} from '@attraccess/plugins-backend-sdk';
import { controlNode, hostDataWithFlows } from './persistence.test-utils';
import { configurationFlowImpacts } from './configuration/flow-references';
import type { WagoConfigurationSnapshot } from './configuration/model';
import type { WagoService } from './controllers/service';
import { WagoDiagnosticsService } from './diagnostics/service';
import { WagoDiagnosticsStore } from './diagnostics/store';
import { createWagoTestStorage, type WagoTestStorage } from './storage/testing';

/** The host lookup's data matches, over seeded nodes. */
const matching = (nodes: PluginFlowNodeReference[]) => (query: PluginFlowNodeQuery) =>
  nodes.filter((node) => Object.entries(query.dataEquals ?? {}).every(([key, value]) => node.data[key] === value));

// The channel lookups against the plugin's tables (in-memory storage) and a host lookup with the real owner semantics:
// NULL owner columns and the joined flow name. The host lookup's SQL itself is covered by the host adapter's persistence spec.
describe('global-flow references over the plugin storage', () => {
  let test: WagoTestStorage;
  let resourceId: number;
  let flowId: number;
  let otherFlowId: number;

  let hostContext: PluginContext;

  const command = (
    id: string,
    owner: { resourceId?: number; resourceName?: string; flowId: number; flowName: string },
  ) => controlNode(id, { parts: ['lock'], action: 'set' }, owner);

  beforeAll(async () => {
    test = createWagoTestStorage();
    resourceId = 1;
    flowId = 8;
    otherFlowId = 9;
    const nodes = [
      command('resource-node', { resourceId, resourceName: 'Lathe', flowId: 3, flowName: 'Main flow' }),
      command('global-node', { flowId, flowName: 'Power off all' }),
      command('night-node', { flowId: otherFlowId, flowName: 'Night mode' }),
    ];
    hostContext = {
      hostData: hostDataWithFlows(matching(nodes)),
      storage: test.storage,
      persistence: test.persistence,
    } as unknown as PluginContext;
  });

  it('names the global flows that share a channel in the controller diagnostics', async () => {
    const now = new Date().toISOString();
    const controller = await test.tables.controllers.insert({
      hardwareId: 'db-fixture',
      trustState: 'claimed',
      name: 'Workshop',
      mqttServerId: 1,
      pairingCodeHash: 'fixture',
      protocolVersion: '1.0.0',
      runtimeVersion: '0.1.0',
      capabilities: '[]',
      lastSequence: '0',
      lastHeartbeatAt: now,
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    });
    expect(controller.id).toBe(1);
    await test.tables.configurationRevisions.insert({
      controllerId: controller.id,
      revision: 1,
      contentHash: 'a'.repeat(64),
      snapshot: JSON.stringify({ version: 1, physicalPoints: [], logicalChannels: [] }),
      state: 'applied',
      publishedAt: now,
    });
    const service = new WagoDiagnosticsService(hostContext, {
      diagnostics: new WagoDiagnosticsStore(),
    } as unknown as WagoService);
    const { references } = await service.get(controller.id);
    expect(references.find((item) => item.nodeId === 'resource-node')).toMatchObject({
      flowId: 3,
      conflict: true,
      conflictFlowIds: [flowId, otherFlowId],
    });
    expect(references.find((item) => item.nodeId === 'global-node')).toMatchObject({
      flowId,
      flowName: 'Power off all',
      href: '/devices/flows/' + flowId + '?node=global-node',
    });
  });

  it('lists global-flow nodes with their name in the publication impacts', async () => {
    const snapshot = { version: 1, physicalPoints: [], logicalChannels: [] } as unknown as WagoConfigurationSnapshot;
    // Removing the commanded channel is a change that reaches its flow references.
    const previous = {
      ...snapshot,
      logicalChannels: [{ id: 'lock', physicalPointId: 'point', capabilities: ['output'] }],
    } as unknown as WagoConfigurationSnapshot;
    const [impact] = await configurationFlowImpacts(hostContext, 1, previous, snapshot);
    expect(impact.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeId: 'resource-node', resourceId, flowId: 3, flowName: 'Main flow' }),
        expect.objectContaining({ nodeId: 'global-node', resourceId: null, flowId, flowName: 'Power off all' }),
      ]),
    );
  });
});
