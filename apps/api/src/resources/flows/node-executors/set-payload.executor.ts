import { FlowNodeRecord, SetPayloadNodeDataSchema } from '@attraccess/application-models';
import { set as lodashSet } from 'lodash-es';
import z from 'zod';
import { NodeExecutionContext, NodeExecutor, NodeProcessingResult } from './node-executor.interface';
import { payloadPath } from './payload-path';

export class SetPayloadExecutor implements NodeExecutor {
  async execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult> {
    const { entries } = node.data as z.infer<typeof SetPayloadNodeDataSchema>;

    const newPayload: Record<string, unknown> = JSON.parse(JSON.stringify(input ?? {}));

    for (const entry of entries ?? []) {
      const compiledValue = ctx.compileTemplate(entry.value ?? '', input);
      lodashSet(newPayload, payloadPath(newPayload, entry.key), compiledValue);
    }

    return { payload: newPayload };
  }
}
