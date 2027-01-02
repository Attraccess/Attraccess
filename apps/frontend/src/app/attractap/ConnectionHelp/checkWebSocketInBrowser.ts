const PAIRING_SUBPROTOCOL = 'attractap-pairing.v1';
const TIMEOUT_MS = 8_000;

/**
 * Opens the readers' WebSocket at the address this browser uses and closes it at once. Nothing is sent, so the server
 * sees no pairing request. False also covers a proxy that drops the subprotocol: browsers refuse that connection.
 */
export function checkWebSocketInBrowser(baseUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`${baseUrl.replace(/^http/, 'ws')}/api/attractap/websocket`, PAIRING_SUBPROTOCOL);
    const finish = (opened: boolean) => {
      clearTimeout(timer);
      socket.onopen = socket.onclose = socket.onerror = null;
      socket.close();
      resolve(opened);
    };
    const timer = setTimeout(() => finish(false), TIMEOUT_MS);
    socket.onopen = () => finish(socket.protocol === PAIRING_SUBPROTOCOL);
    socket.onerror = () => finish(false);
    socket.onclose = () => finish(false);
  });
}
