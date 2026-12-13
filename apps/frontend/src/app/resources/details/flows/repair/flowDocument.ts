import { FlowRepairProblemCode, type FlowDocumentValidationDto } from '@attraccess/react-query-client';

/**
 * A flow as text, what the API found wrong with it, and its nodes and connections; null when the text is not a flow.
 * Login data is in the canvas only: the text is to be shown and copied.
 */
export type CheckedDocument = FlowDocumentValidationDto;

/** Indented JSON, so each node starts on a line of its own; a text that is not JSON stays as it is. */
export function formatDocument(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** What can be put right in the editor of a node; everything else has to be solved in the text. */
const EDITABLE_CODES: ReadonlySet<`${FlowRepairProblemCode}`> = new Set([
  FlowRepairProblemCode.UNKNOWN_DEVICE,
  FlowRepairProblemCode.INVALID_SETTING,
  FlowRepairProblemCode.BROKEN_TEMPLATE,
]);

export const canOpenOnCanvas = ({ canvas, problems }: Pick<CheckedDocument, 'canvas' | 'problems'>): boolean =>
  canvas !== null && problems.every(({ code, nodeId }) => EDITABLE_CODES.has(code) && nodeId !== null);
