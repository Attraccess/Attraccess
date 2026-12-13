import type { FlowNodeRecord } from '@attraccess/application-models';
import { DeviceNodeFailure, DeviceTargetGoneError, NOT_CONFIGURED } from '../../../devices/errors';
import { deviceRefOf, labelOf, partKeyOf } from '../../../devices/model/node-config';
import { deviceResult } from '../../../devices/model/node-result';
import type { FlowFailureKind, NodeProcessingResult } from './node-executor.interface';

export const deviceFailureKind = (error: unknown): FlowFailureKind =>
  error instanceof DeviceNodeFailure ? error.kind : 'node-failure';

/**
 * Runs a device node. Whatever goes wrong, the failure says what stands under the node's label from now on: an earlier
 * node may have used the same one, and its value must not pass for this node's.
 */
export async function runDeviceNode(
  node: FlowNodeRecord,
  run: (label: string) => Promise<NodeProcessingResult>,
): Promise<NodeProcessingResult> {
  const config = node.data ?? {};
  const label = labelOf(config);
  if (!label) throw new Error(NOT_CONFIGURED);
  try {
    return await run(label);
  } catch (error) {
    if (error instanceof DeviceNodeFailure) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const device = deviceRefOf(config);
    const name = error instanceof DeviceTargetGoneError ? error.deviceName : null;
    throw new DeviceNodeFailure(
      message,
      'node-failure',
      {
        [label]: {
          ...(device ? deviceResult(device, name, partKeyOf(config)) : {}),
          available: false,
          value: null,
          outcome: 'failed',
          reason: message,
          data: null,
        },
      },
      { cause: error },
    );
  }
}
