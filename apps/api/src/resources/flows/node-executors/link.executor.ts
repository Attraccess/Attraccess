import { FlowNodeRecord } from '@attraccess/application-models';
import { NodeExecutionContext, NodeExecutor, NodeProcessingResult } from './node-executor.interface';

/** "Send to flow": the engine continues the run at the receivers; the node has no output of its own. */
export class LinkOutExecutor implements NodeExecutor {
  async execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult> {
    if (!ctx.sendToLinks) throw new Error('Links are not available in this run');
    await ctx.sendToLinks(node.data);
    return { payload: input };
  }
}
