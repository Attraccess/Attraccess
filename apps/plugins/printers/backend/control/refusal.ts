// What people are told when a printer did not do what it was asked: why, as far as the printer said.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { PrinterError, type CommandResult } from '../drivers/contract';
import { failureText, PrinterFailure, type FailureCode } from './failure';

/** The drivers' own reasons that say more than the outcome. */
const REASONS: Readonly<Record<string, FailureCode>> = {
  developer_mode_required: 'developer_mode_required',
  busy: 'busy',
  no_job: 'not_printing',
  not_supported: 'not_supported',
  auth_failed: 'rejected_credentials',
  mapping_failed: 'mapping_failed',
  not_done: 'not_done',
};

/** What a driver's reason says; null when that is no more than the outcome does. */
export function reasonFailure(reason: string | undefined): PrinterFailure | null {
  if (reason && Object.hasOwn(REASONS, reason)) return new PrinterFailure(REASONS[reason]);
  const status = /^status_(\d+)$/.exec(reason ?? '');
  return status && new PrinterFailure('rejected_status', { status: status[1] });
}

/** Null when the printer did it. Never tells the printer's raw answer. */
export function refusalFailure({ outcome, reason, refusal }: CommandResult): PrinterFailure | null {
  if (outcome === 'confirmed' || outcome === 'sent') return null;
  if (outcome === 'unreachable') return new PrinterFailure('offline');
  if (outcome === 'unconfirmed') return new PrinterFailure('unconfirmed');
  const known = reasonFailure(reason);
  if (known) return known;
  if (refusal?.text)
    return new PrinterFailure('rejected_because', { text: refusal.text, code: refusal.code }, refusal.url);
  if (refusal) return new PrinterFailure('rejected_code', { code: refusal.code }, refusal.url);
  return new PrinterFailure('rejected');
}

/** Why a file did not get to the printer, as far as the printer said. */
export function uploadFailure(error: unknown): PrinterFailure {
  const known = error instanceof PrinterError && reasonFailure(error.code === 'rejected' ? error.message : error.code);
  return known || new PrinterFailure('upload_failed');
}

export const textOf = (failure: PrinterFailure) => failureText(failure.code, failure.values);

/** The same where no link can stand beside it: an error number nobody has a text for is explained on a page. */
export function explained(failure: PrinterFailure): DeviceText {
  const text = textOf(failure);
  const { code, help } = failure;
  return code === 'rejected_code' && help ? { en: `${text.en} ${help.en}`, de: `${text.de} ${help.de}` } : text;
}
