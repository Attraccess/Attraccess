// What the fake printer's servers share: a self-signed certificate and TLS listeners that can go away and come back.
import { webcrypto, X509Certificate } from 'node:crypto';
import 'reflect-metadata';
import type { AddressInfo, Socket } from 'node:net';
import { createServer, type Server, type TLSSocket } from 'node:tls';
import * as x509 from '@peculiar/x509';

x509.cryptoProvider.set(webcrypto as unknown as Crypto);

export interface FakeCertificate {
  cert: string;
  key: string;
  fingerprint: string;
}

export async function createFakeCertificate(name = 'CN=fake-bambu'): Promise<FakeCertificate> {
  const algorithm = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
  const keys = await webcrypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  const certificate = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: '01',
    name,
    notBefore: new Date(Date.now() - 86_400_000),
    notAfter: new Date(Date.now() + 86_400_000),
    signingAlgorithm: algorithm,
    keys: keys as CryptoKeyPair,
  });
  const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
  return {
    cert: certificate.toString('pem'),
    key: `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g)?.join('\n')}\n-----END PRIVATE KEY-----\n`,
    fingerprint: new X509Certificate(certificate.toString('pem')).fingerprint256,
  };
}

export class FakeListener {
  port = 0;
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly certificate: () => FakeCertificate,
    private readonly serve: (socket: TLSSocket) => void,
    private readonly ticketKeys?: Buffer,
  ) {}

  async listen(): Promise<void> {
    if (this.server) return;
    const { cert, key } = this.certificate();
    const server = createServer({ cert, key, ticketKeys: this.ticketKeys }, (socket) => {
      socket.on('error', () => undefined);
      this.serve(socket);
    });
    server.on('connection', (socket: Socket) => {
      this.sockets.add(socket);
      socket.on('error', () => undefined);
      socket.on('close', () => this.sockets.delete(socket));
    });
    server.on('tlsClientError', () => undefined);
    await new Promise<void>((resolve) => server.listen(this.port, '127.0.0.1', resolve));
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    for (const socket of this.sockets) socket.destroy();
    await closed;
  }
}
