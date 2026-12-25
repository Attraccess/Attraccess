// Bambu printers announce themselves with SSDP messages to port 2021.
import { createSocket } from 'node:dgram';
import type { FoundPrinter } from '../contract';
import { announcedModel } from './models';

const SERVICE = 'urn:bambulab-com:device:3dprinter:1';
const MULTICAST = '239.255.255.250';
const ANNOUNCE_PORT = 2021;
const MAX_FOUND = 100;

/** The printer in an announcement or search answer; null for everything else. */
export function parseSsdp(packet: Buffer, address: string): FoundPrinter | null {
  if (packet.length > 4096) return null;
  const headers = new Map<string, string>();
  for (const line of packet.toString('utf8').split(/\r?\n/).slice(1)) {
    const at = line.indexOf(':');
    if (at > 0) headers.set(line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim());
  }
  if (headers.get('nt') !== SERVICE && headers.get('st') !== SERVICE) return null;
  const serial = headers.get('usn')?.replace(/[^A-Za-z0-9_-]/g, '') || null;
  const model = headers.get('devmodel.bambu.com');
  const location = headers.get('location');
  return {
    driver: 'bambu',
    name: headers.get('devname.bambu.com')?.slice(0, 100) || serial || address,
    // Only an IPv4 address is taken from the packet, never a host name or URL.
    host: location && /^(\d{1,3}\.){3}\d{1,3}$/.test(location) ? location : address,
    port: null,
    serial,
    model: model ? announcedModel(model.slice(0, 40)) : null,
  };
}

export function searchMessage(port: number): Buffer {
  return Buffer.from(
    `M-SEARCH * HTTP/1.1\r\nHOST: ${MULTICAST}:${port}\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${SERVICE}\r\n\r\n`,
  );
}

/** Everybody who announced themselves within `timeoutMs`; nothing when the port cannot be taken. */
export function discoverBambu(timeoutMs: number, port = ANNOUNCE_PORT): Promise<FoundPrinter[]> {
  return new Promise((resolve) => {
    const socket = createSocket({ type: 'udp4', reuseAddr: true });
    const found = new Map<string, FoundPrinter>();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      resolve([...found.values()]);
    };
    const timer = setTimeout(finish, timeoutMs);
    socket.on('error', finish);
    socket.on('message', (packet, sender) => {
      const printer = parseSsdp(packet, sender.address);
      if (printer && found.size < MAX_FOUND) found.set(printer.serial ?? printer.host, printer);
    });
    socket.bind(port, () => {
      try {
        socket.addMembership(MULTICAST);
      } catch {
        // No multicast route: broadcasts still arrive.
      }
      // Answers to the search are a bonus; a failure to send it is none.
      for (const target of [1990, ANNOUNCE_PORT])
        socket.send(searchMessage(target), target, MULTICAST, () => undefined);
    });
  });
}
