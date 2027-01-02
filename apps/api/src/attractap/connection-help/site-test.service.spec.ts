import 'reflect-metadata';
import * as x509 from '@peculiar/x509';
import { X509Certificate, webcrypto } from 'crypto';
import * as dns from 'dns';
import { readFileSync } from 'fs';
import * as http from 'http';
import * as https from 'https';
import * as net from 'net';
import { join } from 'path';
import * as tls from 'tls';
import { WebSocketServer } from 'ws';
import { closedPort } from '../../mqtt/servers/mqtt-test-broker.test-fixture';
import type { SettingsService } from '../../settings/settings.service';
import { readerWebSocketOptions } from '../websockets/websocket-transport-options';
import { ReaderSiteTestService, SITE_TEST_STEP_MS } from './site-test.service';
import { readTrustedCas } from './trusted-cas';

// The public authorities are a fixed list in Node; a test adds its own.
jest.mock('tls', () => ({ ...jest.requireActual('tls'), rootCertificates: [] }));

const HOST = 'attraccess.example.test';
const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const;
const DAY = 86_400_000;

x509.cryptoProvider.set(webcrypto as never);

interface Issued {
  certificate: x509.X509Certificate;
  keys: CryptoKeyPair;
}

interface IssueOptions {
  name: string;
  issuer?: Issued;
  ca?: boolean;
  host?: string;
  notBefore?: Date;
  notAfter?: Date;
  issuerPublished?: boolean;
}

let serial = 1;
async function issue({ name, issuer, ca, host, notBefore, notAfter, issuerPublished }: IssueOptions): Promise<Issued> {
  const keys = (await webcrypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair;
  const certificate = await x509.X509CertificateGenerator.create({
    serialNumber: `0${serial++ % 9}`,
    subject: `CN=${name}`,
    issuer: issuer?.certificate.subject ?? `CN=${name}`,
    notBefore: notBefore ?? new Date(Date.now() - 2 * DAY),
    notAfter: notAfter ?? new Date(Date.now() + DAY),
    signingAlgorithm: ALGORITHM,
    publicKey: keys.publicKey,
    signingKey: (issuer?.keys ?? keys).privateKey,
    extensions: [
      new x509.BasicConstraintsExtension(Boolean(ca), undefined, true),
      ...(host ? [new x509.SubjectAlternativeNameExtension([{ type: 'dns', value: host }])] : []),
      ...(issuerPublished
        ? [new x509.AuthorityInfoAccessExtension({ caIssuers: new x509.GeneralName('url', 'http://ca.test/i.crt') })]
        : []),
    ],
  });
  return { certificate, keys };
}

async function tlsOptions(...chain: Issued[]): Promise<https.ServerOptions> {
  const key = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', chain[0].keys.privateKey)).toString('base64');
  return {
    cert: chain.map(({ certificate }) => certificate.toString('pem')).join('\n'),
    key: `-----BEGIN PRIVATE KEY-----\n${key.match(/.{1,64}/g)?.join('\n')}\n-----END PRIVATE KEY-----\n`,
  };
}

describe('ReaderSiteTestService', () => {
  const servers: net.Server[] = [];
  let root: Issued;
  let pairingConnections = 0;
  let pairingMessages = 0;

  beforeAll(async () => {
    root = await issue({ name: 'Trusted Root', ca: true });
  });
  beforeEach(() => {
    pairingConnections = 0;
    pairingMessages = 0;
    jest.spyOn(dns.promises, 'lookup').mockResolvedValue([{ address: '127.0.0.1', family: 4 }] as never);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await Promise.all(
      servers.splice(0).map((server) => {
        if (server instanceof http.Server || server instanceof https.Server) server.closeAllConnections();
        return new Promise((resolve) => server.close(resolve));
      }),
    );
  });

  async function start(server: net.Server): Promise<number> {
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as net.AddressInfo).port;
  }

  const attraccess: http.RequestListener = (request, response) => {
    if (request.url === '/api/info') return void response.end(JSON.stringify({ name: 'Attraccess API' }));
    response.writeHead(404).end();
  };

  /** Attraccess without a proxy, or behind one that forwards WebSockets. */
  async function startAttraccess(tls?: https.ServerOptions): Promise<number> {
    const server = tls ? https.createServer(tls, attraccess) : http.createServer(attraccess);
    const sockets = new WebSocketServer({ server, path: '/api/attractap/websocket', ...readerWebSocketOptions });
    sockets.on('connection', (socket) => {
      pairingConnections += 1;
      socket.on('message', () => (pairingMessages += 1));
      socket.on('error', () => undefined);
    });
    return await start(server);
  }

  /** As a proxy that drops `Upgrade`: the request arrives as an ordinary one. */
  async function startPlain(listener: http.RequestListener): Promise<number> {
    const server = http.createServer(listener);
    server.on('upgrade', (request, socket) => {
      const response = new http.ServerResponse(request);
      response.assignSocket(socket as never);
      response.on('finish', () => socket.end());
      response.shouldKeepAlive = false;
      listener(request, response as never);
    });
    return await start(server);
  }

  async function run(url: string | null) {
    class Service extends ReaderSiteTestService {
      protected override trustedCas(): string[] {
        return [root.certificate.toString('pem')];
      }
    }
    const result = await new Service({ getUrl: async () => url } as unknown as SettingsService).run();
    return { ...result, by: Object.fromEntries(result.checks.map(({ check, ...rest }) => [check, rest])) };
  }

  const ok = { status: 'ok', finding: null, httpStatus: null };

  it('finds nothing wrong with Attraccess over plain HTTP, and starts no pairing', async () => {
    const port = await startAttraccess();
    const result = await run(`http://${HOST}:${port}`);
    expect(result).toMatchObject({
      cause: null,
      applicationUrl: `http://${HOST}:${port}`,
      by: { address: ok, reachable: ok, certificate: { status: 'skipped' }, websocket: { status: 'ok' } },
    });
    expect([pairingConnections, pairingMessages]).toEqual([1, 0]);
  });

  it('names the proxy when Attraccess answers but the WebSocket does not get through', async () => {
    const port = await startPlain(attraccess);
    const result = await run(`http://${HOST}:${port}`);
    expect(result.cause).toBe('proxy-websocket');
    expect(result.by.websocket).toEqual({ status: 'failed', finding: 'not_forwarded', httpStatus: 404 });
  });

  it.each([
    ['another web server', 404, {}, 'address', 'other_server'],
    ['a proxy without Attraccess behind it', 502, {}, 'server-down', 'server_down'],
    ['a CDN that cannot reach the server', 521, {}, 'server-down', 'server_down'],
    ['a redirect to https', 301, { location: `https://${HOST}/` }, 'ssl-mismatch', 'redirect_to_https'],
  ])('recognizes %s', async (_, status, headers, cause, finding) => {
    const port = await startPlain((_request, response) => response.writeHead(status, headers).end('<html>'));
    const result = await run(`http://${HOST}:${port}`);
    expect(result.cause).toBe(cause);
    expect(result.by.websocket).toEqual({ status: 'failed', finding, httpStatus: status });
  });

  it('recognizes a proxy that drops the subprotocol header', async () => {
    const server = http.createServer(attraccess);
    new WebSocketServer({ server, handleProtocols: () => false });
    const result = await run(`http://${HOST}:${await start(server)}`);
    expect(result.cause).toBe('session-failed');
    expect(result.by.websocket.finding).toBe('no_subprotocol');
  });

  describe('certificates', () => {
    const certificateOf = async (...chain: Issued[]) => {
      const port = await startAttraccess(await tlsOptions(...chain));
      const result = await run(`https://${HOST}:${port}`);
      // A wrong certificate does not hide whether the proxy forwards WebSockets.
      expect(result.by.websocket.status).toBe('ok');
      return { cause: result.cause, ...result.by.certificate };
    };
    const fault = (finding: string) => ({ cause: 'certificate', status: 'failed', finding, httpStatus: null });

    it('accepts a complete chain to a certificate authority the readers trust', async () => {
      const intermediate = await issue({ name: 'Intermediate', issuer: root, ca: true });
      const leaf = await issue({ name: HOST, host: HOST, issuer: intermediate });
      expect(await certificateOf(leaf, intermediate)).toEqual({ cause: null, ...ok });
    });

    it('finds a missing intermediate certificate', async () => {
      const intermediate = await issue({ name: 'Intermediate', issuer: root, ca: true });
      const leaf = await issue({ name: HOST, host: HOST, issuer: intermediate, issuerPublished: true });
      expect(await certificateOf(leaf)).toEqual(fault('incomplete_chain'));
    });

    it('finds self-signed, expired and wrongly named certificates', async () => {
      expect(await certificateOf(await issue({ name: HOST, host: HOST }))).toEqual(fault('self_signed'));
      const notAfter = new Date(Date.now() - DAY);
      expect(await certificateOf(await issue({ name: HOST, host: HOST, issuer: root, notAfter }))).toEqual(
        fault('expired'),
      );
      expect(await certificateOf(await issue({ name: 'x', host: 'other.example.test', issuer: root }))).toEqual(
        fault('wrong_name'),
      );
    });

    it('finds a certificate that is not valid yet', async () => {
      const notBefore = new Date(Date.now() + DAY / 2);
      const leaf = await issue({ name: HOST, host: HOST, issuer: root, notBefore });
      expect(await certificateOf(leaf)).toEqual(fault('not_yet_valid'));
    });

    it('finds an authority that browsers trust and readers do not', async () => {
      const known = await issue({ name: 'Public Root', ca: true });
      const publicRoots = tls.rootCertificates as string[];
      publicRoots.push(known.certificate.toString('pem'));
      try {
        const leaf = await issue({ name: HOST, host: HOST, issuer: known });
        expect(await certificateOf(leaf, known)).toEqual(fault('not_trusted_by_reader'));
      } finally {
        publicRoots.pop();
      }
    });

    it('finds an authority nobody knows', async () => {
      const own = await issue({ name: 'Own Root', ca: true });
      const leaf = await issue({ name: HOST, host: HOST, issuer: own });
      expect(await certificateOf(leaf, own)).toEqual(fault('unknown_authority'));
    });
  });

  it('recognizes https on a plain port and http on a TLS port', async () => {
    const plain = await run(`https://${HOST}:${await startAttraccess()}`);
    expect([plain.cause, plain.by.certificate.finding]).toEqual(['ssl-mismatch', 'plain_http']);

    const leaf = await issue({ name: HOST, host: HOST, issuer: root });
    const secure = await run(`http://${HOST}:${await startAttraccess(await tlsOptions(leaf))}`);
    expect([secure.cause, secure.by.websocket.finding]).toEqual(['ssl-mismatch', 'https_port']);
  });

  it('recognizes a port that speaks neither https nor http', async () => {
    const port = await start(
      net.createServer((socket) =>
        socket
          .on('error', () => undefined)
          .resume()
          .end('SSH-2.0-x\r\n'),
      ),
    );
    const result = await run(`https://${HOST}:${port}`);
    expect([result.cause, result.by.certificate.finding]).toEqual(['address', 'tls_failed']);
  });

  it('does not call an address broken that only this server cannot reach', async () => {
    const closed = await run(`http://${HOST}:${await closedPort()}`);
    expect(closed.cause).toBeNull();
    expect(closed.by.reachable).toEqual({ status: 'not_tested', finding: 'no_answer', httpStatus: null });
    expect(closed.by.websocket.status).toBe('not_tested');

    jest.spyOn(dns.promises, 'lookup').mockRejectedValue(new Error('ENOTFOUND'));
    const unknown = await run(`https://${HOST}`);
    expect(unknown.cause).toBeNull();
    expect(unknown.by.address).toEqual({ status: 'not_tested', finding: 'dns_failed', httpStatus: null });
  });

  it('says that readers cannot use localhost', async () => {
    const result = await run(`http://localhost:${await startAttraccess()}`);
    expect(result.cause).toBe('address');
    expect(result.by.address.finding).toBe('loopback');
    expect(result.by.websocket.status).toBe('ok');
  });

  it.each([null, 'attraccess.example.test', 'localhost:3000'])(
    'tests nothing with the Application URL %s',
    async (url) => {
      const result = await run(url);
      expect(result).toMatchObject({ applicationUrl: null, cause: null });
      expect(result.checks.every(({ status }) => status === 'not_tested')).toBe(true);
    },
  );

  it('starts no second lookup while an abandoned one still holds its thread', async () => {
    const service = new ReaderSiteTestService({ getUrl: async () => `http://${HOST}` } as unknown as SettingsService);
    const lookup = jest.spyOn(dns.promises, 'lookup').mockReturnValue(new Promise(() => undefined) as never);
    jest.useFakeTimers();
    try {
      const first = service.run();
      await jest.advanceTimersByTimeAsync(SITE_TEST_STEP_MS);
      await first;
      const { checks } = await service.run();
      expect(checks[0]).toMatchObject({ status: 'not_tested', finding: 'dns_failed' });
      expect(lookup).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('runs one test at a time', async () => {
    const getUrl = jest.fn().mockResolvedValue(null);
    const service = new ReaderSiteTestService({ getUrl } as unknown as SettingsService);
    await Promise.all([service.run(), service.run()]);
    expect(getUrl).toHaveBeenCalledTimes(1);
    await service.run();
    expect(getUrl).toHaveBeenCalledTimes(2);
  });
});

describe('the certificate authorities of the reader firmware', () => {
  const COPY = join(__dirname, '../../assets/attractap-trusted-cas.pem');
  const SOURCE = join(__dirname, '../../../../attractap/firmware/tools/trusted-cas.pem');

  it('are the ones the server tests against', () => {
    expect(readFileSync(COPY, 'utf8')).toBe(readFileSync(SOURCE, 'utf8'));
    const certificates = readTrustedCas(COPY).map((pem) => new X509Certificate(pem));
    expect(certificates).toHaveLength(20);
    expect(certificates.every((certificate) => certificate.ca)).toBe(true);
  });
});
