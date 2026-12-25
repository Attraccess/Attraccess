// One mDNS PTR query for a service type over node:dgram, answering with the A records of everybody who replied. Asks for
// a unicast reply so that it does not have to share port 5353 with a host responder.
import { createSocket } from 'node:dgram';

const MDNS_ADDRESS = '224.0.0.251';
const MDNS_PORT = 5353;
const TYPE_A = 1;
const QCLASS_IN_UNICAST = 0x8001;

export function buildQuery(service: string): Buffer {
  const labels = service.split('.');
  const nameLength = labels.reduce((total, label) => total + 1 + Buffer.byteLength(label), 0) + 1;
  const packet = Buffer.alloc(12 + nameLength + 4);
  packet.writeUInt16BE(1, 4);
  let offset = 12;
  for (const label of labels) {
    packet.writeUInt8(Buffer.byteLength(label), offset);
    offset += 1;
    offset += packet.write(label, offset, 'utf8');
  }
  offset += 1;
  packet.writeUInt16BE(12, offset);
  packet.writeUInt16BE(QCLASS_IN_UNICAST, offset + 2);
  return packet;
}

/** Name at `start` (compression followed once per pointer) and the offset after it. */
function readName(packet: Buffer, start: number): { name: string; end: number } {
  const labels: string[] = [];
  let offset = start;
  let end: number | null = null;
  for (let jumps = 0; offset < packet.length && jumps < 20; ) {
    const length = packet[offset];
    if (length === 0) return { name: labels.join('.'), end: end ?? offset + 1 };
    if ((length & 0xc0) === 0xc0) {
      end ??= offset + 2;
      offset = ((length & 0x3f) << 8) | packet[offset + 1];
      jumps += 1;
      continue;
    }
    labels.push(packet.toString('utf8', offset + 1, offset + 1 + length));
    offset += length + 1;
  }
  return { name: labels.join('.'), end: end ?? packet.length };
}

export interface MdnsAnswer {
  address: string;
  /** Host name of the A record, without `.local`. */
  name: string;
}

/** The A records of a reply that mentions the service. Malformed packets give nothing. */
export function parseReply(packet: Buffer, service: string): MdnsAnswer[] {
  try {
    if (packet.length < 12 || !packet.includes(service.split('.')[0])) return [];
    const questions = packet.readUInt16BE(4);
    const records = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10);
    let offset = 12;
    for (let i = 0; i < questions; i += 1) offset = readName(packet, offset).end + 4;
    const answers: MdnsAnswer[] = [];
    for (let i = 0; i < records && offset < packet.length; i += 1) {
      const { name, end } = readName(packet, offset);
      const type = packet.readUInt16BE(end);
      const dataLength = packet.readUInt16BE(end + 8);
      const data = end + 10;
      if (type === TYPE_A && dataLength === 4)
        answers.push({ address: [...packet.subarray(data, data + 4)].join('.'), name: name.replace(/\.local$/, '') });
      offset = data + dataLength;
    }
    return answers;
  } catch {
    return [];
  }
}

/** Everybody who answered for `service` (for example `_moonraker._tcp.local`) within `timeoutMs`. */
export function browse(service: string, timeoutMs: number): Promise<MdnsAnswer[]> {
  return new Promise((resolve) => {
    const socket = createSocket('udp4');
    const found = new Map<string, MdnsAnswer>();
    const finish = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on('error', () => undefined);
      socket.close();
      resolve([...found.values()]);
    };
    const timer = setTimeout(finish, timeoutMs);
    socket.on('error', finish);
    socket.on('message', (packet) => {
      for (const answer of parseReply(packet, service)) if (found.size < 100) found.set(answer.address, answer);
    });
    socket.send(buildQuery(service), MDNS_PORT, MDNS_ADDRESS, (error) => {
      if (error) finish();
    });
  });
}
