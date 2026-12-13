import type { FlowNodeRecord } from '@attraccess/application-models';
import type { DeviceWaitService } from '../../../devices/flow/device-wait.service';
import { DeviceNodeFailure } from '../../../devices/errors';
import { timeoutIsFailure } from '../../../devices/model/node-config';
import { deviceFailureKind, runDeviceNode } from './device-node-failure';
import type { NodeExecutor, NodeProcessingResult } from './node-executor.interface';

/** "Wait for device": continues once the state or event came, or what the node says about a timeout. */
export class DeviceWaitExecutor implements NodeExecutor {
  constructor(private readonly waits: Pick<DeviceWaitService, 'wait'>) {}

  async execute(node: FlowNodeRecord, input: object): Promise<NodeProcessingResult> {
    const config = node.data ?? {};
    return runDeviceNode(node, async (label) => {
      const result = await this.waits.wait(config);
      if (result.outcome === 'timeout' && timeoutIsFailure(config)) {
        throw new DeviceNodeFailure(
          `What the node waits for did not happen in time at "${result.deviceName}".`,
          'acknowledgement-timeout',
          { [label]: result },
        );
      }
      return {
        payload: { ...input, [label]: result },
        outputHandle: result.outcome === 'timeout' ? 'timeout' : 'output',
      };
    });
  }

  getFailureKind = deviceFailureKind;
}
