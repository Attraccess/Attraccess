import { PENDING_START_MS } from '../constants';
import type { PendingStart, PrinterRow } from '../storage';

/**
 * A start through Attraccess is under way: `sending` while the file travels or the printer has not reported the job
 * yet, `unconfirmed` when it never answered.
 */
export function startState(printer: Pick<PrinterRow, 'pendingStart'>, now: Date): 'sending' | 'unconfirmed' | null {
  const pending = printer.pendingStart as PendingStart | null;
  if (pending === null || now.getTime() - Date.parse(pending.at) >= PENDING_START_MS) return null;
  return pending.unconfirmed ? 'unconfirmed' : 'sending';
}
