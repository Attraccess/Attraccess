// What a failed conversation with a Shelly says about the device, its values and the action that was asked for.
import type { DeviceActionResult, DeviceHealthState } from '@attraccess/plugins-backend-sdk';
import { ShellyHttpStatusError, ShellyNetworkError } from '../communication/http-client';
import { ShellyRpcError } from '../communication/rpc-socket';
import { AdminPasswordUnavailableException } from '../devices/device-errors';
import { OtherDeviceError } from '../devices/identity';

export interface Problem {
  state: DeviceHealthState;
  reason: string;
}

/** Why a device gives no values now, as a stable code. */
export function problemOf(error: unknown): Problem {
  if (error instanceof AdminPasswordUnavailableException) {
    return { state: 'faulted', reason: error.problem === 'missing' ? 'password_missing' : 'password_rejected' };
  }
  if (error instanceof OtherDeviceError) return { state: 'unreachable', reason: 'other_device_at_address' };
  if (error instanceof ShellyRpcError || error instanceof ShellyHttpStatusError) {
    return { state: 'faulted', reason: 'device_error' };
  }
  return { state: 'unreachable', reason: 'device_unreachable' };
}

const DEADLINE_EXCEEDED = -104;

/** Whether the device itself said no, so it certainly did nothing. */
const saidNo = (error: unknown): boolean =>
  error instanceof ShellyHttpStatusError || (error instanceof ShellyRpcError && error.code !== DEADLINE_EXCEEDED);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** `asked`: the action was already said to the device when it failed. */
export function failedAction(error: unknown, asked: boolean): DeviceActionResult {
  const reason = messageOf(error);
  if (error instanceof AdminPasswordUnavailableException) return { outcome: asked ? 'rejected' : 'refused', reason };
  if (!asked || (error instanceof ShellyNetworkError && !error.sent)) return { outcome: 'unreachable', reason };
  return { outcome: saidNo(error) ? 'rejected' : 'unconfirmed', reason };
}
