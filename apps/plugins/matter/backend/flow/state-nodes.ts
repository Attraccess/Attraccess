// The nodes that start a flow from a Matter device, read a value from it and wait for one (ATT-1010).
import type {
  PluginFlowExecutionNodeDefinition,
  PluginFlowNodeDefinition,
  PluginFlowTriggerNodeDefinition,
  PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { failureBehaviorOf } from './common-fields';
import {
  MATTER_EVENT_NODE_TYPE,
  MATTER_HEALTH_CHANGED_NODE_TYPE,
  MATTER_READ_STATE_NODE_TYPE,
  MATTER_STATE_CHANGED_NODE_TYPE,
  MATTER_WAIT_FOR_STATE_NODE_TYPE,
} from './node-types';
import { stateOutput, type StateOutput } from './output';
import { unavailable } from './reading';
import { targetOf, type Config } from './state-config';
import type { MatterNodeKind, MatterStateSchemaService } from './state-schema.service';
import type { MatterStateReadService } from './state-read.service';
import type { MatterFlowTriggerService } from './trigger.service';
import type { MatterStateWaitService } from './wait.service';

export type StateNodeServices = {
  schemas: Pick<MatterStateSchemaService, 'schema' | 'validate'>;
  triggers: Pick<MatterFlowTriggerService, 'nodesChanging'>;
  reads: Pick<MatterStateReadService, 'read'>;
  waits: Pick<MatterStateWaitService, 'wait'>;
  logger: Pick<PluginContext['logger'], 'warn'>;
};

const configSchema = { dynamic: true, type: 'object', properties: {}, preview: [] };
const flowScopes = ['resource', 'global'] as const;

/** What **Log and continue** passes on: no value, and what went wrong as on the failure output. */
type Nothing = { matter: StateOutput | null; flowError: { kind: 'node-failure'; message: string } };

/**
 * Runs a read or a wait. With **Log and continue** the host would pass on the payload as it came in, and with it the
 * `matter` object of an earlier node: another device's value, taken for this one's. So the failure is answered here.
 */
async function orNothing<T extends object>(
  config: Config,
  logger: StateNodeServices['logger'],
  run: () => Promise<T>,
): Promise<T | Nothing> {
  try {
    return await run();
  } catch (error) {
    if (failureBehaviorOf(config) !== 'log-and-continue') throw error;
    const target = targetOf(config);
    const nothing = target && unavailable(null, 'device_unreachable', target.offered.value.unit);
    const message = error instanceof Error ? error.message : String(error);
    logger.warn?.(`A Matter flow node failed and the flow continues: ${message}`);
    return {
      matter: target && nothing && stateOutput(target, nothing, null),
      flowError: { kind: 'node-failure', message },
    };
  }
}

export function createMatterStateNodes(services: () => StateNodeServices): PluginFlowNodeDefinition[] {
  const trigger = (
    kind: MatterNodeKind,
    texts: Pick<PluginFlowTriggerNodeDefinition, 'type' | 'label' | 'description'>,
  ): PluginFlowTriggerNodeDefinition => ({
    ...texts,
    configSchema,
    isInput: true,
    inputs: [],
    outputs: ['output'],
    flowScopes: [...flowScopes],
    resolveConfigSchema: (config, context) => services().schemas.schema(kind, config, context.purpose),
    validateConfig: (config) => {
      services().triggers.nodesChanging();
      return services().schemas.validate(kind, config);
    },
  });
  const execution = (
    kind: MatterNodeKind,
    definition: Pick<PluginFlowExecutionNodeDefinition, 'type' | 'label' | 'description' | 'outputs' | 'execute'>,
  ): PluginFlowExecutionNodeDefinition => ({
    ...definition,
    configSchema,
    inputs: ['input'],
    flowScopes: [...flowScopes],
    resolveConfigSchema: (config, context) => services().schemas.schema(kind, config, context.purpose),
    validateConfig: (config) => services().schemas.validate(kind, config),
    getFailureBehavior: (config) => failureBehaviorOf(config),
    getFailureKind: () => 'node-failure',
  });
  return [
    trigger('event', {
      type: MATTER_EVENT_NODE_TYPE,
      label: 'Matter event',
      description: 'Start a flow when a Matter door lock sends an event, such as an alarm or an unlocking.',
    }),
    trigger('changed', {
      type: MATTER_STATE_CHANGED_NODE_TYPE,
      label: 'Matter state changed',
      description: 'Start a flow when a value of a Matter device changes or crosses a limit.',
    }),
    trigger('health', {
      type: MATTER_HEALTH_CHANGED_NODE_TYPE,
      label: 'Matter device health changed',
      description: 'Start a flow when a Matter device becomes unreachable, reachable again, stale or faulted.',
    }),
    execution('read', {
      type: MATTER_READ_STATE_NODE_TYPE,
      label: 'Matter read state',
      description: 'Read a value of a Matter device, for example its energy counter for a meter.',
      outputs: ['output', 'unavailable', 'failure'],
      execute: async (node, input) => {
        const matter = await orNothing(node.data, services().logger, () => services().reads.read(node.data));
        if ('flowError' in matter) return { payload: { ...input, ...matter }, outputHandle: 'output' };
        return { payload: { ...input, matter }, outputHandle: matter.available ? 'output' : 'unavailable' };
      },
    }),
    execution('wait', {
      type: MATTER_WAIT_FOR_STATE_NODE_TYPE,
      label: 'Matter wait for state',
      description: 'Wait until a value of a Matter device meets a condition, then continue.',
      outputs: ['output', 'timeout', 'detached', 'failure'],
      execute: async (node, input) => {
        const matter = await orNothing(node.data, services().logger, () => services().waits.wait(node.data));
        if ('flowError' in matter) return { payload: { ...input, ...matter }, outputHandle: 'output' };
        return {
          payload: { ...input, matter },
          outputHandle: matter.outcome === 'matched' ? 'output' : matter.outcome,
        };
      },
    }),
  ];
}
