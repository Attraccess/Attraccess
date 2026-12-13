import { redactFlowData } from '../flow-audit';

export const formatted = (value: unknown) => JSON.stringify(value, null, 2);

/** The text with every login masked; also for a text that is no JSON. */
export function maskedDocument(text: string): string {
  try {
    return formatted(redactFlowData(JSON.parse(text)));
  } catch {
    return redactFlowData(text) as string;
  }
}
