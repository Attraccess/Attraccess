import {
  type PluginContext,
  type PluginFlowNodeQuery,
  type PluginFlowNodeReference,
} from '@attraccess/plugins-backend-sdk';
import { controlNode, hostDataWithFlows } from './persistence.test-utils';
import { configurationFlowImpacts } from './configuration/flow-references';
import type { WagoConfigurationSnapshot } from './configuration/model';
import { flowReferences } from './devices/flow-references';
import { findWagoFlowNodes } from './devices/flow-nodes';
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

  it('finds the global flows that share a channel', async () => {
    const found = await findWagoFlowNodes(hostContext, { controllerId: 1 });
    const references = flowReferences(found, []);
    expect(references.filter((item) => item.conflict).map((item) => item.flowName)).toEqual(
      expect.arrayContaining(['Power off all', 'Night mode']),
    );
  });

  it('lists global flows with their name in the apply impacts', async () => {
    const snapshot = { version: 1, physicalPoints: [], logicalChannels: [] } as unknown as WagoConfigurationSnapshot;
    // Removing the commanded channel is a change that reaches its flow references.
    const previous = {
      ...snapshot,
      logicalChannels: [{ id: 'lock', physicalPointId: 'point', capabilities: ['output'] }],
    } as unknown as WagoConfigurationSnapshot;
    const [impact] = await configurationFlowImpacts(hostContext, 1, previous, snapshot);
    expect(impact.flows).toEqual(
      expect.arrayContaining([
        { resourceId, flowId: 3, flowName: 'Main flow' },
        { resourceId: null, flowId, flowName: 'Power off all' },
        { resourceId: null, flowId: otherFlowId, flowName: 'Night mode' },
      ]),
    );
  });
});
