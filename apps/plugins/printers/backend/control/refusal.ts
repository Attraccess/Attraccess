// What people are told when a printer did not do what it was asked: why, as far as the printer said.
import type { CommandResult } from '../drivers/contract';
import { failureText, PrinterFailure, type FailureCode } from './failure';

/** The drivers' own reasons that say more than the outcome. */
const REASONS: Readonly<Record<string, FailureCode>> = {
  developer_mode_required: 'developer_mode_required',
  busy: 'busy',
  no_job: 'not_printing',
  not_supported: 'not_supported',
  auth_failed: 'rejected_credentials',
};

/** Null when the printer did it. Never tells the printer's raw answer. */
export function refusalFailure({ outcome, reason, refusal }: CommandResult): PrinterFailure | null {
  if (outcome === 'confirmed' || outcome === 'sent') return null;
  if (outcome === 'unreachable') return new PrinterFailure('offline');
  if (outcome === 'unconfirmed') return new PrinterFailure('unconfirmed');
  if (reason && Object.hasOwn(REASONS, reason)) return new PrinterFailure(REASONS[reason]);
  if (refusal?.text)
    return new PrinterFailure('rejected_because', { text: refusal.text, code: refusal.code }, refusal.url);
  if (refusal) return new PrinterFailure('rejected_code', { code: refusal.code }, refusal.url);
  const status = /^status_(\d+)$/.exec(reason ?? '');
  return status ? new PrinterFailure('rejected_status', { status: status[1] }) : new PrinterFailure('rejected');
}

export const textOf = (failure: PrinterFailure) => failureText(failure.code, failure.values);
