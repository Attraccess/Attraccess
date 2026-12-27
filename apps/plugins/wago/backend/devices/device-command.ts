import type { DeviceActionOutcome, DeviceActionRequest, DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { WagoCommandError } from '../commands/handler';
import type { WagoService } from '../controllers/service';
import { controllerIdOf } from './controllers-directory';
import { ACKNOWLEDGEMENT_TIMEOUT_SECONDS } from './description';

const OUTCOMES: Record<WagoCommandError['kind'], DeviceActionOutcome> = {
  refused: 'refused',
  'transport-dispatch': 'unreachable',
  'controller-rejection': 'rejected',
  // Sent, or at least handed to the broker: the controller may have acted.
  'acknowledgement-timeout': 'unconfirmed',
  cancelled: 'unconfirmed',
};

/**
 * A controller that restarts reports itself before its runtime is confirmed, which mostly takes a few milliseconds.
 * Ends before the time an action may take (`description.ts`) is over.
 */
const RUNTIME_CHECK_MS = 3_000;
const LOOK_EVERY_MS = 50;

/** Waits a moment while the runtime is only being checked. Replacing it takes minutes: nobody waits for that. */
async function runtimeChecked(wago: WagoService, controllerId: number): Promise<void> {
  const until = Date.now() + RUNTIME_CHECK_MS;
  while (wago.runtimeGate(controllerId) === 'runtime_check' && Date.now() < until)
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
}

/** Sends one action of a flow or a test to the controller, and waits for what the controller says about it. */
export async function executeDeviceCommand(
  wago: WagoService,
  { deviceId, part, action, arguments: values, executionId }: DeviceActionRequest,
): Promise<DeviceActionResult> {
  const controllerId = controllerIdOf(deviceId);
  if (controllerId === null) return { outcome: 'refused', reason: 'The controller does not exist.' };
  await runtimeChecked(wago, controllerId);
  try {
    // The same run asks with the same ID, which the controller answers with `duplicate` instead of acting again.
    await wago.executeCommand(
      {
        controllerId,
        channelId: part,
        action,
        value: values.value,
        acknowledgementTimeoutSeconds: ACKNOWLEDGEMENT_TIMEOUT_SECONDS,
      },
      executionId,
    );
    return { outcome: 'confirmed' };
  } catch (error) {
    if (error instanceof WagoCommandError) return { outcome: OUTCOMES[error.kind], reason: error.message };
    // Not claimed.
    if (error instanceof ConflictException || error instanceof NotFoundException)
      return { outcome: 'refused', reason: error.message };
    throw error;
  }
}
