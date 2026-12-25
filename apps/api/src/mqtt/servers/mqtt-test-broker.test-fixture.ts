import { webcrypto } from 'node:crypto';
import * as net from 'node:net';
import * as tls from 'node:tls';
import * as x509 from '@peculiar/x509';

x509.cryptoProvider.set(webcrypto as unknown as Crypto);

export interface SeenConnect {
  clientId: string;
  username: string | null;
  password: string | null;
}

/** What the broker answers a CONNECT with: 0 accepted, 4 bad username or password, 5 not authorized. */
export interface TestBrokerOptions {
  /** A function gets the number of the CONNECT, counted from 1: a broker that refuses only for a while. */
  returnCode?: number | ((attempt: number) => number);
  tls?: { cert: string; key: string };
  /** The address it listens on; 127.0.0.1 when not given. */
  host?: string;
}

export interface TestBroker {
  port: number;
  seen: SeenConnect[];
  /** Every topic filter asked for, with the number of the CONNECT it came after. */
  subscriptions: Array<{ attempt: number; topic: string }>;
  published: Array<{ topic: string; payload: string }>;
  /** Cuts every open connection, as a broker that restarts does. */
  dropConnections(): void;
  close(): Promise<void>;
}

/** Reads the CONNECT packet of MQTT 3.1.1: its client ID and credentials. */
export function readConnect(packet: Buffer): SeenConnect {
  let offset = 1;
  while (packet[offset++] & 0x80) {
    /* the remaining length */
  }
  const text = () => {
    const length = packet.readUInt16BE(offset);
    const value = packet.subarray(offset + 2, offset + 2 + length).toString();
    offset += 2 + length;
    return value;
  };
  text(); // protocol name
  const flags = packet[offset + 1];
  offset += 4; // level, flags, keep alive
  const clientId = text();
  if (flags & 0x04) {
    text(); // will topic
    text(); // will message
  }
  const username = flags & 0x80 ? text() : null;
  const password = flags & 0x40 ? text() : null;
  return { clientId, username, password };
}

/** The first complete packet of what a client sent, or null while part of it is missing. */
function nextPacket(received: Buffer): { packet: Buffer; body: Buffer; rest: Buffer } | null {
  let length = 0;
  let offset = 1;
  for (let shift = 0; ; shift += 7) {
    if (offset >= received.length) return null;
    const byte = received[offset++];
    length |= (byte & 0x7f) << shift;
    if (!(byte & 0x80)) break;
  }
  const end = offset + length;
  if (received.length < end) return null;
  return { packet: received.subarray(0, end), body: received.subarray(offset, end), rest: received.subarray(end) };
}

/** A small MQTT broker on a free local port, plain or with TLS: answers CONNECT and SUBSCRIBE, notes QoS 0 messages. */
export async function startTestBroker(options: TestBrokerOptions = {}): Promise<TestBroker> {
  const seen: SeenConnect[] = [];
  const subscriptions: TestBroker['subscriptions'] = [];
  const published: TestBroker['published'] = [];
  const sockets = new Set<net.Socket>();
  const onConnection = (socket: net.Socket) => {
    let received = Buffer.alloc(0);
    let attempt = 0;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => undefined);
    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      // CONNECT is 0x10; a TLS ClientHello (0x16) to a plain listener is not one.
      if (attempt === 0 && received[0] !== 0x10) return socket.destroy();
      for (let next = nextPacket(received); next; next = nextPacket(received)) {
        const { packet, body } = next;
        received = Buffer.from(next.rest);
        const type = packet[0] >> 4;
        if (type === 1) {
          attempt = seen.push(readConnect(packet));
          const { returnCode = 0 } = options;
          const answer = typeof returnCode === 'function' ? returnCode(attempt) : returnCode;
          socket.write(Buffer.from([0x20, 0x02, 0x00, answer]));
        } else if (type === 3) {
          const topicEnd = 2 + body.readUInt16BE(0);
          published.push({ topic: body.subarray(2, topicEnd).toString(), payload: body.subarray(topicEnd).toString() });
        } else if (type === 8) {
          const topic = body.subarray(4, 4 + body.readUInt16BE(2)).toString();
          subscriptions.push({ attempt, topic });
          socket.write(Buffer.from([0x90, 0x03, body[0], body[1], 0x00]));
        }
      }
    });
  };
  const server = options.tls ? tls.createServer(options.tls, onConnection) : net.createServer(onConnection);
  server.on('tlsClientError', () => undefined);
  await new Promise<void>((resolve) => server.listen(0, options.host ?? '127.0.0.1', resolve));
  return {
    port: (server.address() as net.AddressInfo).port,
    seen,
    subscriptions,
    published,
    dropConnections: () => sockets.forEach((socket) => socket.destroy()),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** A listener that accepts a connection and closes it without a word, as a broker refusing a client may. */
export async function startClosingListener(): Promise<{ port: number; close(): Promise<void> }> {
  const server = net.createServer((socket) => {
    // Reads on, so it sees the other side close and the server can close too.
    socket.on('error', () => undefined).resume();
    socket.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as net.AddressInfo).port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** Whether this host can listen on the IPv6 loopback address. */
export async function ipv6LoopbackAvailable(): Promise<boolean> {
  const server = net.createServer();
  return new Promise((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(0, '::1', () => server.close(() => resolve(true)));
  });
}

/** A port nothing listens on. */
export async function closedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

export interface TestCertificate {
  caPem: string;
  cert: string;
  key: string;
}

const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;

/** A CA and a server certificate for `localhost` and 127.0.0.1, valid until `notAfter`. */
export async function createTestCertificate(notAfter = new Date(Date.now() + 86_400_000)): Promise<TestCertificate> {
  const caKeys = await webcrypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify']);
  const notBefore = new Date(Date.now() - 172_800_000);
  const ca = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: '01',
    name: 'CN=Test CA',
    notBefore,
    notAfter: new Date(Date.now() + 86_400_000),
    signingAlgorithm: ALGORITHM,
    keys: caKeys as CryptoKeyPair,
    extensions: [new x509.BasicConstraintsExtension(true, undefined, true)],
  });
  const keys = await webcrypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify']);
  const leaf = await x509.X509CertificateGenerator.create({
    serialNumber: '02',
    subject: 'CN=localhost',
    issuer: ca.subject,
    notBefore,
    notAfter,
    signingAlgorithm: ALGORITHM,
    publicKey: keys.publicKey as CryptoKey,
    signingKey: caKeys.privateKey as CryptoKey,
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.SubjectAlternativeNameExtension([
        { type: 'dns', value: 'localhost' },
        { type: 'ip', value: '127.0.0.1' },
      ]),
    ],
  });
  const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
  return {
    caPem: ca.toString('pem'),
    cert: leaf.toString('pem'),
    key: `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g)?.join('\n')}\n-----END PRIVATE KEY-----\n`,
  };
}
