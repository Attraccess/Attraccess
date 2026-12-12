import type { PluginFlowExecutionNodeDefinition } from '@attraccess/plugins-backend-sdk';
import type { ShellyFlowControlService } from './control.service';
import { SHELLY_CONTROL_NODE_TYPE } from './node-types';

/**
 * `plugin.shelly.control`: one action on one output of a Shelly. Its `deviceId` is also what links the device to the
 * resource whose flow holds the node (the resource page's Shelly tile reads it); nothing else is stored.
 */
export function createShellyControlNode(service: () => ShellyFlowControlService): PluginFlowExecutionNodeDefinition {
  return {
    type: SHELLY_CONTROL_NODE_TYPE,
    label: 'Shelly control',
    description: 'Switch an output of a Shelly device on or off, or toggle it.',
    configSchema: { dynamic: true, type: 'object', properties: {}, preview: [] },
    inputs: ['input'],
    outputs: ['output', 'failure'],
    isOutput: true,
    flowScopes: ['resource', 'global'],
    resolveConfigSchema: (config, schemaContext) => service().schema(config, schemaContext.purpose),
    validateConfig: (config) => service().validateConfig(config),
    // Opting in to the host's external-effect failure policy: fail the flow, take `failure`, or log and continue.
    getFailureBehavior: (config) => service().failureBehavior(config),
    getFailureKind: (error) => service().failureKind(error),
    execute: (node, input) => service().execute(node, input),
  };
}
