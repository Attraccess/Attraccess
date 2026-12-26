// What deleting a file from a printer says: a file offered on other printers goes from those too.
import type { PrinterFile } from '../api';

export const deleteText = (file: PrinterFile, printerId: number) =>
  file.printerIds.some((other) => other !== printerId) ? 'files.deleteTextShared' : 'files.deleteText';
