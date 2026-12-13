import { createHash } from 'node:crypto';

/** A UUID derived from a name: the same name always gives the same one (RFC 9562 version 8, variant 10). */
function uuidOf(name: string): string {
  const hex = createHash('sha256').update(name).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Names one part's action in one flow run: a provider that remembers it never does the same one twice. */
export const flowExecutionId = (runId: string, nodeId: string, part: string): string =>
  uuidOf(`device-action:${runId}:${nodeId}:${part}`);

/** Groups the actions of one flow run. The run ID itself is no UUID. */
export const flowCorrelationId = (runId: string): string => uuidOf(`device-flow-run:${runId}`);
