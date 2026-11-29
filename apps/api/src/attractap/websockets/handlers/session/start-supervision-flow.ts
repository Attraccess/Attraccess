import type { AuthenticatedWebSocket } from '../../websocket.types';

/**
 * Two-card supervision (ATT-493): the flow a start of this user at this reader belongs to. Only a flow the reader
 * started for this very user counts: a web-started flow is approved on the server, and an approval for someone else
 * must not carry over to whoever is logged in now.
 */
export function startSupervisionFlow(socket: AuthenticatedWebSocket, resourceId: number, userId: number | null) {
  const current = socket.state.supervisionFlow;
  return current && !current.webInitiated && current.resourceId === resourceId && current.requesterUserId === userId
    ? current
    : null;
}
