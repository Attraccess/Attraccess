import {
  FlowRepairProblemCode,
  type FlowDocumentCanvasDto,
  type FlowDocumentValidationDto,
  type FlowRepairProblemDto,
} from '@attraccess/react-query-client';
import { FLOW_EXPORT_VERSION } from '../flowFile';

/** A flow as text, and what is wrong with it. */
export interface CheckedDocument {
  document: string;
  problems: FlowRepairProblemDto[];
  /** The nodes and connections of the text; null when the text is not a flow. */
  canvas: FlowDocumentCanvasDto | null;
}

const formatted = (value: unknown) => JSON.stringify(value, null, 2);

/** Indented JSON, so each node starts on a line of its own; a text that is not JSON stays as it is. */
export function formatDocument(text: string): string {
  try {
    return formatted(JSON.parse(text));
  } catch {
    return text;
  }
}

/** The text a validation was made for, as the repair screen shows it: without the words an AI writes around the JSON. */
export function checkedDocument(text: string, { canvas, problems }: FlowDocumentValidationDto): CheckedDocument {
  if (!canvas) return { document: formatDocument(text), problems, canvas };
  const isOld = problems.some(({ code }) => code === FlowRepairProblemCode.OLD_FILE_VERSION);
  const document = formatted(isOld ? canvas : { version: FLOW_EXPORT_VERSION, ...canvas });
  return { document, problems, canvas };
}

/** What can be put right in the editor of a node; everything else has to be solved in the text. */
const EDITABLE_CODES: ReadonlySet<`${FlowRepairProblemCode}`> = new Set([
  FlowRepairProblemCode.UNKNOWN_DEVICE,
  FlowRepairProblemCode.INVALID_SETTING,
  FlowRepairProblemCode.BROKEN_TEMPLATE,
]);

export const canOpenOnCanvas = ({ canvas, problems }: Pick<CheckedDocument, 'canvas' | 'problems'>): boolean =>
  canvas !== null && problems.every(({ code, nodeId }) => EDITABLE_CODES.has(code) && nodeId !== null);
