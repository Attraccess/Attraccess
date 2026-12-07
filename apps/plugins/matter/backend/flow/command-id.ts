import { createHash, randomUUID } from 'node:crypto';

/** A UUID derived from a name: the same name always gives the same one (RFC 9562 version 8, variant 10). */
function uuidOf(name: string): string {
  const hex = createHash('sha256').update(name).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The command ID of one endpoint's command in one flow run: the same run, node and endpoint always give the same UUID,
 * so a replayed run answers with the remembered outcome and sends nothing (the sidecar also refuses a repeated ID).
 * Without a run ID (an older host) every execution is its own command.
 */
export function flowCommandId(flowRunId: string | undefined, nodeId: string, endpointId: number): string {
  if (!flowRunId) return randomUUID();
  return uuidOf(`matter-flow:${flowRunId}:${nodeId}:${endpointId}`);
}

/**
 * The correlation ID of every command of one flow run. The host's run ID is not a UUID, which the commands and their
 * audit entries need: the same run always gives the same one, so all endpoints of a run group together. Null without a
 * run ID (each command then gets its own).
 */
export function flowCorrelationId(flowRunId: string | undefined): string | null {
  return flowRunId ? uuidOf(`matter-flow-run:${flowRunId}`) : null;
}
