// The nodes that start a flow from a Shelly and read a value from it (ATT-1566). Both name their device in `deviceId`, like
// the control node, so the resource page lists it.
import type {
  PluginFlowExecutionNodeDefinition,
  PluginFlowTriggerNodeDefinition,
} from '@attraccess/plugins-backend-sdk';
import { SHELLY_READ_STATE_NODE_TYPE, SHELLY_STATE_CHANGED_NODE_TYPE } from './node-types';
import { failureBehaviorOf } from './selection';
import type { ShellyStateReadService } from './state-read.service';
import type { ShellyStateSchemaService } from './state-schema.service';
import type { ShellyFlowTriggerService } from './trigger.service';

export interface StateNodeServices {
  schemas: Pick<ShellyStateSchemaService, 'schema' | 'validate'>;
  triggers: Pick<ShellyFlowTriggerService, 'nodesChanging'>;
  reads: Pick<ShellyStateReadService, 'read'>;
}

const configSchema = { dynamic: true, type: 'object', properties: {}, preview: [] };

export function createShellyStateNodes(
  services: () => StateNodeServices,
): [PluginFlowTriggerNodeDefinition, PluginFlowExecutionNodeDefinition] {
  return [
    {
      type: SHELLY_STATE_CHANGED_NODE_TYPE,
      label: 'Shelly state changed',
      description: 'Start a flow when a value of a Shelly device changes or crosses a limit.',
      configSchema,
      isInput: true,
      inputs: [],
      outputs: ['output'],
      flowScopes: ['resource', 'global'],
      resolveConfigSchema: (config, context) => services().schemas.schema('changed', config, context.purpose),
      validateConfig: (config) => {
        services().triggers.nodesChanging();
        return services().schemas.validate('changed', config);
      },
    },
    {
      type: SHELLY_READ_STATE_NODE_TYPE,
      label: 'Shelly read state',
      description: 'Read a value of a Shelly device, for example its energy counter for a meter.',
      configSchema,
      inputs: ['input'],
      outputs: ['output', 'unavailable', 'failure'],
      flowScopes: ['resource', 'global'],
      resolveConfigSchema: (config, context) => services().schemas.schema('read', config, context.purpose),
      validateConfig: (config) => services().schemas.validate('read', config),
      getFailureBehavior: (config) => failureBehaviorOf(config),
      getFailureKind: () => 'node-failure',
      execute: async (node, input) => {
        const shelly = await services().reads.read(node.data);
        return { payload: { ...input, shelly }, outputHandle: shelly.available ? 'output' : 'unavailable' };
      },
    },
  ];
}
