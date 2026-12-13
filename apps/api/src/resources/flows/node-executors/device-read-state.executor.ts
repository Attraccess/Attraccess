import type { FlowNodeRecord } from '@attraccess/application-models';
import type { DeviceReadService } from '../../../devices/flow/device-read.service';
import { runDeviceNode } from './device-node-failure';
import type { NodeExecutor, NodeProcessingResult } from './node-executor.interface';

/** "Read device state": continues with the value, or at `unavailable` when there is none. */
export class DeviceReadStateExecutor implements NodeExecutor {
  constructor(private readonly reads: Pick<DeviceReadService, 'read'>) {}

  async execute(node: FlowNodeRecord, input: object): Promise<NodeProcessingResult> {
    return runDeviceNode(node, async (label) => {
      const result = await this.reads.read(node.data ?? {});
      return { payload: { ...input, [label]: result }, outputHandle: result.available ? 'output' : 'unavailable' };
    });
  }
}
