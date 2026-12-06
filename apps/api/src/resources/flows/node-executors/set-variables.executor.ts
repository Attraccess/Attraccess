import { FlowNodeRecord, ResourceFlowVariableScope, SetVariablesNodeDataSchema } from '@attraccess/application-models';
import { ResourceFlowVariablesService } from '../variables/resource-flow-variables.service';
import { runResourceId, variableOwner } from './flow.utils';
import { NodeExecutionContext, NodeExecutor, NodeProcessingResult } from './node-executor.interface';

export class SetVariablesExecutor implements NodeExecutor {
  constructor(private readonly variablesService: ResourceFlowVariablesService) {}

  async execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult> {
    const data = SetVariablesNodeDataSchema.parse(node.data);
    for (const item of data.variables) {
      const renderedKey = ctx.compileTemplate(item.key, input);
      const renderedValue = ctx.compileTemplate(item.value, input);
      let parsed: unknown = renderedValue;
      try {
        parsed = JSON.parse(renderedValue);
      } catch {
        // leave as raw string
      }
      const scope = item.scope as ResourceFlowVariableScope;
      await this.variablesService.set(scope, variableOwner(node, scope, ctx), renderedKey, parsed, {
        resourceId: runResourceId(node, ctx),
        // Only a global flow is a source of its own: for a resource flow, "self" is its resource.
        globalFlowId: node.resourceId == null ? node.flowId : null,
        flowId: node.flowId,
      });
    }
    return { payload: input };
  }
}
