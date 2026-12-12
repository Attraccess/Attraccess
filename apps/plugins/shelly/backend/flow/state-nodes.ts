// The nodes that start a flow from a Shelly and read a value from it (ATT-1566). Both name their device in `deviceId`, like
// the control node, so the resource page lists it.
import type {
  PluginContext,
  PluginFlowExecutionNodeDefinition,
  PluginFlowTriggerNodeDefinition,
} from '@attraccess/plugins-backend-sdk';
import { SHELLY_READ_STATE_NODE_TYPE, SHELLY_STATE_CHANGED_NODE_TYPE } from './node-types';
import { noReading } from './reading';
import { failureBehaviorOf } from './selection';
import { targetOf, type Config } from './state-config';
import type { ShellyStateReadService } from './state-read.service';
import type { ShellyStateSchemaService } from './state-schema.service';
import type { ShellyFlowTriggerService } from './trigger.service';

export interface StateNodeServices {
  schemas: Pick<ShellyStateSchemaService, 'schema' | 'validate'>;
  triggers: Pick<ShellyFlowTriggerService, 'nodesChanging'>;
  reads: Pick<ShellyStateReadService, 'read'>;
}

type Logger = Pick<PluginContext['logger'], 'warn'>;

/**
 * What **Log and continue** passes on when the read itself failed. The host would pass on the payload as it came in, and
 * with it the `shelly` object of an earlier node: another value, taken for this one. So the failure is answered here.
 */
function nothingRead(config: Config, error: unknown, logger: Logger) {
  const target = targetOf(config);
  const message = error instanceof Error ? error.message : String(error);
  logger.warn?.(`A Shelly read state node failed and the flow continues: ${message}`);
  const device = target && { id: target.deviceId, name: `Shelly ${target.deviceId}` };
  return {
    shelly: target && device && noReading(device, target, 'device_unreachable'),
    flowError: { kind: 'node-failure', message },
  };
}

const configSchema = { dynamic: true, type: 'object', properties: {}, preview: [] };

export function createShellyStateNodes(
  services: () => StateNodeServices,
  logger: Logger,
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
      validateConfig: (config, context) => {
        services().triggers.nodesChanging();
        return services().schemas.validate('changed', config, context);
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
      validateConfig: (config, context) => services().schemas.validate('read', config, context),
      getFailureBehavior: (config) => failureBehaviorOf(config),
      getFailureKind: () => 'node-failure',
      execute: async (node, input) => {
        try {
          const shelly = await services().reads.read(node.data);
          return { payload: { ...input, shelly }, outputHandle: shelly.available ? 'output' : 'unavailable' };
        } catch (error) {
          if (failureBehaviorOf(node.data) !== 'log-and-continue') throw error;
          return { payload: { ...input, ...nothingRead(node.data, error, logger) }, outputHandle: 'output' };
        }
      },
    },
  ];
}
