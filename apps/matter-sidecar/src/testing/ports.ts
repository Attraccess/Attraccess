import { createSocket } from 'node:dgram';

// Below the ephemeral ranges of Linux and macOS: a port from there can go to any other socket between this check and
// the device's own bind.
const FIRST_PORT = 20_000;
const PORT_COUNT = 10_000;
// Test processes running at the same time start far apart.
let offset = (process.pid * 97) % PORT_COUNT;

/** A currently free UDP port, so parallel test runs do not share a Matter port. */
export async function freeUdpPort(): Promise<number> {
  for (let attempt = 0; attempt < PORT_COUNT; attempt++) {
    const port = FIRST_PORT + offset;
    offset = (offset + 1) % PORT_COUNT;
    if (await isFree(port)) return port;
  }
  throw new Error('no free UDP port');
}

/** Binds like the Matter device does: IPv6 with IPv4 on the same port. */
function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createSocket('udp6');
    socket.once('error', () => {
      socket.close();
      resolve(false);
    });
    socket.bind(port, () => socket.close(() => resolve(true)));
  });
}
