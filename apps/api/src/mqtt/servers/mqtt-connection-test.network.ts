import * as tls from 'node:tls';
import * as mqtt from 'mqtt';

export const BROKER_CLOSED_MESSAGE =
  'The broker closed the connection without accepting the login (a TLS port, or a refused client?)';

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || (error as { code?: string }).code || error.name;
  return String(error);
}

/** The host without the brackets an IPv6 address needs in a URL (`[::1]` → `::1`). */
export function bareHost(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

export function handshake(options: tls.ConnectionOptions, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(options);
    const end = () => socket.destroy();
    signal.addEventListener('abort', end, { once: true });
    socket.once('secureConnect', () => {
      const protocol = socket.getProtocol();
      end();
      resolve(protocol ?? 'TLS');
    });
    socket.once('error', (error) => {
      end();
      reject(error);
    });
    socket.once('close', () => reject(new Error('The connection closed during the TLS handshake')));
  });
}

/** CONNECT and CONNACK, then a clean disconnect. A broker that closes without a CONNACK fails at once. */
export function mqttLogin(url: string, options: mqtt.IClientOptions, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = mqtt.connect(url, options);
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      client.on('error', () => undefined);
      if (error) {
        client.end(true);
        reject(error);
      } else {
        // A clean disconnect, so the broker does not publish a last will.
        client.end(false, () => resolve());
      }
    };
    signal.addEventListener('abort', () => finish(new Error('The login was cancelled')), { once: true });
    client.once('connect', () => finish());
    // A refused login comes as an error first; a close alone (reconnect is off) means no CONNACK came at all.
    client.once('error', (error) => finish(error));
    client.once('close', () => finish(new Error(BROKER_CLOSED_MESSAGE)));
  });
}
