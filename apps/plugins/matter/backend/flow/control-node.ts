import type { PluginFlowExecutionNodeDefinition } from '@attraccess/plugins-backend-sdk';
import type { MatterFlowControlService } from './control.service';
import { FLOW_OUTCOMES } from './outcome';

export const MATTER_CONTROL_NODE_TYPE = 'plugin.matter.control';

export function createMatterControlNode(service: () => MatterFlowControlService): PluginFlowExecutionNodeDefinition {
  return {
    type: MATTER_CONTROL_NODE_TYPE,
    label: 'Matter control',
    description: 'Send a command to a Matter device and continue on what it confirmed.',
    configSchema: { dynamic: true, type: 'object', properties: {}, preview: [] },
    inputs: ['input'],
    outputs: [...FLOW_OUTCOMES, 'failure'],
    isOutput: true,
    flowScopes: ['resource', 'global'],
    resolveConfigSchema: (config, schemaContext) => service().schema(config, schemaContext.purpose),
    validateConfig: (config) => service().validateConfig(config),
    getFailureBehavior: (config) => service().failureBehavior(config),
    getFailureKind: (error) => service().failureKind(error),
    execute: (node, input, context) => service().execute(node, input, context),
  };
}
