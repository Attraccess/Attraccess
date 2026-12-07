import { createHash, randomUUID } from 'node:crypto';

/**
 * The command ID of one endpoint's command in one flow run: the same run, node and endpoint always give the same UUID,
 * so a replayed run answers with the remembered outcome and sends nothing (the sidecar also refuses a repeated ID).
 * Without a run ID (an older host) every execution is its own command.
 */
export function flowCommandId(flowRunId: string | undefined, nodeId: string, endpointId: number): string {
  if (!flowRunId) return randomUUID();
  const hex = createHash('sha256').update(`matter-flow:${flowRunId}:${nodeId}:${endpointId}`).digest('hex');
  // RFC 9562 version 8 (custom), variant 10.
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
