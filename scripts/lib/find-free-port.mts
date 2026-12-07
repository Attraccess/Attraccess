// Pure port-probing helpers for dev-server launcher
// FEATURE: dev-server-port-isolation

import { connect, createServer } from 'node:net';

/** The loopback addresses `localhost` can resolve to. A server on either one owns the port for `localhost` clients. */
export const LOOPBACK_HOSTS = ['127.0.0.1', '::1'];

function canBind(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, host);
  });
}

/** True when something accepts connections on `host:port`. */
export function isListening(port: number, host: string, timeoutMs = 300): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    const done = (listening: boolean) => {
      socket.destroy();
      resolve(listening);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * True when `port` can be bound on `host` and nothing listens on it on IPv4 or IPv6 loopback. Binding 0.0.0.0 succeeds
 * on macOS even while another process holds [::1]:port, and `localhost` clients (such as the Vite proxy) would then
 * reach that other process.
 */
export async function isPortFree(port: number, host = '0.0.0.0'): Promise<boolean> {
  if (!(await canBind(port, host))) return false;
  if (port === 0) return true;
  const listening = await Promise.all(LOOPBACK_HOSTS.map((loopback) => isListening(port, loopback)));
  return !listening.some(Boolean);
}

export async function findFreePort(start: number, maxAttempts = 100, host = '0.0.0.0'): Promise<number> {
  for (let i = 0; i < maxAttempts; i++) {
    const candidate = start + i;
    if (await isPortFree(candidate, host)) return candidate;
  }
  throw new Error(`No free port found in range ${start}-${start + maxAttempts - 1}`);
}
