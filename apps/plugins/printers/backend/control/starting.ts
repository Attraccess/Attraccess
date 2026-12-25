import { PENDING_START_MS } from '../constants';
import type { PendingStart, PrinterRow } from '../storage';

/** A start through Attraccess is under way: the file travels, or the printer has not reported the job yet. */
export const isStarting = (printer: Pick<PrinterRow, 'pendingStart'>, now: Date): boolean => {
  const pending = printer.pendingStart as PendingStart | null;
  return pending !== null && now.getTime() - Date.parse(pending.at) < PENDING_START_MS;
};
