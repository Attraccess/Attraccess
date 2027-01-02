import { FlowNodeRecord, WaitNodeDataSchema } from '@attraccess/application-models';
import z from 'zod';
import { NodeExecutor, NodeProcessingResult } from './node-executor.interface';

/** The longest delay a timer takes; it fires at once for a longer one. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export class WaitExecutor implements NodeExecutor {
  async execute(node: FlowNodeRecord, input: object): Promise<NodeProcessingResult> {
    const { duration, unit } = node.data as z.infer<typeof WaitNodeDataSchema>;

    let waitDurationMs = duration * 1000;
    if (unit === 'minutes') {
      waitDurationMs *= 60;
    } else if (unit === 'hours') {
      waitDurationMs *= 60 * 60;
    }

    for (let remainingMs = waitDurationMs; remainingMs > 0; remainingMs -= MAX_TIMER_MS) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(remainingMs, MAX_TIMER_MS)));
    }

    return { payload: input };
  }
}
