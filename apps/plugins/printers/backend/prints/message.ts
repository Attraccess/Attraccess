import type { PrintMessage } from '../notifications/notifier';
import type { PrinterRow, PrintRow } from '../storage';

/** Where a message about a printer leads: its machine, or the printer itself. */
export const pageOf = (printer: PrinterRow): string =>
  printer.resourceId ? `/resources/${printer.resourceId}` : `/devices/printers/${printer.id}`;

export const messageOf = (printer: PrinterRow, print: PrintRow): PrintMessage => ({
  key: `print-${print.id}`,
  printerName: printer.name,
  fileName: print.fileName,
  url: pageOf(printer),
});
