import { AttractapEventType } from '../../websocket-socket-state';
import type { AuthenticatedWebSocket } from '../../websocket-socket-state';

/**
 * Whether a pending retry of a screen message is out of date: something newer was sent since. Closing a named screen
 * is always repeated, because the reader ignores it for any other screen.
 */
export function isScreenMessageSuperseded(
  socket: AuthenticatedWebSocket,
  data: { type: string; payload?: Record<string, unknown> },
): boolean {
  const close = data.type === AttractapEventType.UI_SCREEN_CLOSE;
  if (!close && data.type !== AttractapEventType.UI_SCREEN_OPEN) return false;
  if (close && data.payload?.['screenId'] != null) return false;
  const latest = socket.state?.uiScreen?.latest;
  return latest != null && latest !== data.payload;
}
