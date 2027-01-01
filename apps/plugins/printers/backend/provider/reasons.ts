// A driver's reason as Attraccess can show it on the Devices page and in a flow error: one of the reason codes it has
// texts for, or a sentence.
import type { DeviceActionResult, DeviceText } from '@attraccess/plugins-backend-sdk';
import { explained, reasonFailure, refusalFailure, textOf } from '../control/refusal';
import type { CommandResult } from '../drivers/contract';

type Reason = Pick<DeviceActionResult, 'reason' | 'reasonText'>;

const inBoth = (reasonText: DeviceText): Reason => ({ reason: reasonText.en, reasonText });

/** The drivers' own codes that Attraccess has texts for. Null: the outcome alone says all there is to say. */
const REASONS: Readonly<Record<string, Reason | null>> = {
  not_supported: { reason: 'unsupported_feature' },
  invalid: { reason: 'invalid_arguments' },
  closed: { reason: 'device_unreachable' },
  unreachable: { reason: 'device_unreachable' },
  timeout: null,
  rejected: null,
  failed: null,
};

function reasonOf(reason: string): Reason | null {
  if (Object.hasOwn(REASONS, reason)) return REASONS[reason];
  const known = reasonFailure(reason);
  return known ? inBoth(textOf(known)) : { reason };
}

export function deviceResult(result: CommandResult): DeviceActionResult {
  const { outcome, reason } = result;
  const failure = result.refusal && refusalFailure(result);
  if (failure) return { outcome, ...inBoth(explained(failure)) };
  if (outcome === 'unreachable') return { outcome, reason: 'device_unreachable' };
  return { outcome, ...(reason && reasonOf(reason)) };
}
