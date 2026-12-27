// What deleting a file from a printer says: what becomes of it on the other printers it is offered on.
import type { PrinterFile } from '../api';

const TEXTS = { deleted: 'files.deleteTextShared', kept: 'files.deleteTextHere' } as const;

export const deleteText = ({ elsewhere }: PrinterFile) => (elsewhere ? TEXTS[elsewhere] : 'files.deleteText');
