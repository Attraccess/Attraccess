import { closeSync } from 'fs';
import type { AuthenticatedWebSocket } from './websocket.types';

/** Closes the firmware file a socket's update has open, if any. The update opens it again when it needs it. */
export function closeOtaFile(socket: Pick<AuthenticatedWebSocket, 'state'>): void {
  const ota = socket.state?.ota;
  if (ota?.fd === undefined) return;
  const { fd } = ota;
  // Forgotten first: the number may belong to another file once it is closed.
  ota.fd = undefined;
  try {
    closeSync(fd);
  } catch {
    // already closed
  }
}
