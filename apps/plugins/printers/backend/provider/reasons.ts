// A driver's reason as Attraccess can show it on the Devices page and in a flow error: one of the reason codes it has
// texts for, or a sentence.
import type { DeviceActionResult, DeviceText } from '@attraccess/plugins-backend-sdk';
import { failureText, type FailureCode } from '../control/failure';
import { refusalFailure, textOf } from '../control/refusal';
import type { CommandResult } from '../drivers/contract';

type Reason = Pick<DeviceActionResult, 'reason' | 'reasonText'>;

const inBoth = (reasonText: DeviceText): Reason => ({ reason: reasonText.en, reasonText });
const sentence = (code: FailureCode) => inBoth(failureText(code));

/** The drivers' own codes. Null: the outcome alone says all there is to say. */
const REASONS: Readonly<Record<string, Reason | null>> = {
  developer_mode_required: sentence('developer_mode_required'),
  busy: sentence('busy'),
  no_job: sentence('not_printing'),
  not_supported: { reason: 'unsupported_feature' },
  auth_failed: sentence('rejected_credentials'),
  invalid: { reason: 'invalid_arguments' },
  closed: { reason: 'device_unreachable' },
  unreachable: { reason: 'device_unreachable' },
  timeout: null,
  rejected: null,
  failed: null,
};

function reasonOf(reason: string): Reason | null {
  if (Object.hasOwn(REASONS, reason)) return REASONS[reason];
  const status = /^status_(\d+)$/.exec(reason);
  return status ? inBoth(failureText('rejected_status', { status: status[1] })) : { reason };
}

export function deviceResult(result: CommandResult): DeviceActionResult {
  const { outcome, reason } = result;
  const failure = result.refusal && refusalFailure(result);
  if (failure) return { outcome, ...inBoth(textOf(failure)) };
  if (outcome === 'unreachable') return { outcome, reason: 'device_unreachable' };
  return { outcome, ...(reason && reasonOf(reason)) };
}
