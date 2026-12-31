// A driver's reason as Attraccess can show it on the Devices page and in a flow error: one of the reason codes it has
// texts for, or a sentence.
import type { DeviceActionResult } from '@attraccess/plugins-backend-sdk';
import { failureText, type FailureCode } from '../control/failure';
import { refusalFailure, textOf } from '../control/refusal';
import type { CommandResult } from '../drivers/contract';

const sentence = (code: FailureCode) => failureText(code).en;

/** The drivers' own codes. Null: the outcome alone says all there is to say. */
const REASONS: Readonly<Record<string, string | null>> = {
  developer_mode_required: sentence('developer_mode_required'),
  busy: sentence('busy'),
  no_job: sentence('not_printing'),
  not_supported: 'unsupported_feature',
  auth_failed: sentence('rejected_credentials'),
  invalid: 'invalid_arguments',
  closed: 'device_unreachable',
  unreachable: 'device_unreachable',
  timeout: null,
  rejected: null,
  failed: null,
};

function reasonOf(reason: string): string | null {
  if (Object.hasOwn(REASONS, reason)) return REASONS[reason];
  const status = /^status_(\d+)$/.exec(reason);
  return status ? failureText('rejected_status', { status: status[1] }).en : reason;
}

export function deviceResult(result: CommandResult): DeviceActionResult {
  const { outcome, reason } = result;
  const failure = result.refusal && refusalFailure(result);
  if (failure) return { outcome, reason: textOf(failure).en };
  const shown = outcome === 'unreachable' ? 'device_unreachable' : reason ? reasonOf(reason) : null;
  return shown ? { outcome, reason: shown } : { outcome };
}
