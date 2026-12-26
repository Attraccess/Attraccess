// OctoPrint's push updates over SockJS's plain websocket. Each message is `{ "<type>": payload }`.
import WebSocket from 'ws';
import { asObject } from '../shared/values';

export const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;

export interface PushHandlers {
  message: (type: string, payload: Record<string, unknown>) => void;
  close: () => void;
}

/** Subscribes to state and events and logs in with a session of the REST API (`user:session`). */
export function openPush(url: string, auth: string, timeoutMs: number, handlers: PushHandlers): WebSocket {
  const socket = new WebSocket(url, {
    maxPayload: MAX_MESSAGE_BYTES,
    handshakeTimeout: timeoutMs,
    followRedirects: false,
  });
  // Errors are followed by `close`, which is what counts.
  socket.on('error', () => undefined);
  socket.on('close', handlers.close);
  socket.on('open', () => {
    socket.send(
      JSON.stringify({ subscribe: { state: { logs: false, messages: false }, events: true, plugins: false } }),
    );
    socket.send(JSON.stringify({ auth }));
  });
  socket.on('message', (data) => {
    let message: Record<string, unknown> | null;
    try {
      message = asObject(JSON.parse(String(data)));
    } catch {
      return;
    }
    for (const [type, payload] of Object.entries(message ?? {})) {
      const fields = asObject(payload);
      if (fields) handlers.message(type, fields);
    }
  });
  return socket;
}
