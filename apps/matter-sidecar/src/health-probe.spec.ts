import { createServer as createHttpServer, type Server } from 'node:http';
import { deriveSidecarTlsIdentity } from '@attraccess/matter-contract/tls-identity';
import { X509Certificate } from 'node:crypto';
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';
import { loadConfig } from './config';
import { probeLiveness, probeRequest } from './health-probe';
import { TEST_TOKEN, configWith } from './testing/config';

const remote = {
  MATTER_SIDECAR_AUTH_TOKEN: TEST_TOKEN,
  MATTER_SIDECAR_BIND_HOST: '0.0.0.0',
  MATTER_SIDECAR_ALLOWED_HOSTS: 'host.docker.internal',
};

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

/** Answers like the sidecar's `/health/live` (and records what the probe sent). */
const live = (seen: { path?: string; host?: string; authorization?: string }) =>
  ((req, res) => {
    Object.assign(seen, { path: req.url, host: req.headers.host, authorization: req.headers.authorization });
    res.statusCode = req.url === '/health/live' ? 200 : 404;
    res.end('{}');
  }) as Parameters<typeof createHttpServer>[1];

describe('probeRequest', () => {
  it('probes /health/live over loopback with a loopback Host name and no token', () => {
    const options = probeRequest(configWith({ port: 8581 }));
    expect(options).toMatchObject({
      host: '127.0.0.1',
      port: 8581,
      path: '/health/live',
      headers: { host: 'localhost' },
    });
    expect(JSON.stringify(options)).not.toContain(TEST_TOKEN);
  });

  it('reaches a wildcard bind over loopback and a single-address bind on that address', () => {
    expect(probeRequest(configWith({ host: '::' })).host).toBe('127.0.0.1');
    expect(probeRequest(configWith({ host: '192.168.1.5' })).host).toBe('192.168.1.5');
    expect(probeRequest(configWith({ host: '[fd00::5]' })).host).toBe('fd00::5');
  });

  it('verifies the derived certificate with the derived CA', () => {
    const config = loadConfig(remote);
    const options = probeRequest(config);
    expect(options.ca).toEqual((config.tls as { ca: Buffer }).ca);
    expect(options.servername).toBe('localhost');
    expect(options.rejectUnauthorized).toBeUndefined();
  });

  it('pins an operator certificate instead of turning verification off', async () => {
    // An operator leaf issued by a CA this process does not know: only that exact certificate is accepted.
    const leaf = (token: string) => {
      const identity = deriveSidecarTlsIdentity(token, ['sidecar.example']);
      return { cert: new X509Certificate(identity.certificateChain).toString(), key: identity.privateKey };
    };
    const configured = leaf(TEST_TOKEN);
    const options = probeRequest(
      configWith({ tls: { source: 'files', cert: Buffer.from(configured.cert), key: Buffer.from(configured.key) } }),
    );
    expect(options.rejectUnauthorized).toBeUndefined();

    const status = async (presented: { cert: string; key: string }) => {
      const server = createHttpsServer(presented, live({}));
      try {
        const port = await listen(server);
        return await new Promise<number | string>((resolve) => {
          const req = httpsRequest({ ...options, host: '127.0.0.1', port }, (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          });
          req.on('error', (error: Error & { code?: string }) => resolve(error.code ?? error.message));
          req.end();
        });
      } finally {
        server.close();
      }
    };
    await expect(status(configured)).resolves.toBe(200);
    await expect(status(leaf(`${TEST_TOKEN}-other`))).resolves.not.toBe(200);
  });
});

describe('probeLiveness', () => {
  const servers: Server[] = [];
  afterEach(() => servers.splice(0).forEach((server) => server.close()));

  it('counts an idle sidecar as healthy without connecting anywhere', async () => {
    await expect(probeLiveness({ MATTER_SIDECAR_IDLE_WITHOUT_TOKEN: 'true' })).resolves.toBe(true);
  });

  it('is healthy when plain-HTTP /health/live answers 200', async () => {
    const seen = {};
    const server = createHttpServer(live(seen));
    servers.push(server);
    const port = await listen(server);
    await expect(
      probeLiveness({ MATTER_SIDECAR_AUTH_TOKEN: TEST_TOKEN, MATTER_SIDECAR_PORT: String(port) }),
    ).resolves.toBe(true);
    expect(seen).toEqual({ path: '/health/live', host: 'localhost', authorization: undefined });
  });

  it('is healthy over the derived TLS identity, verified', async () => {
    const config = loadConfig(remote);
    const server = createHttpsServer({ cert: config.tls?.cert, key: config.tls?.key }, live({}));
    servers.push(server);
    const port = await listen(server);
    await expect(probeLiveness({ ...remote, MATTER_SIDECAR_PORT: String(port) })).resolves.toBe(true);
  });

  it('is unhealthy when nothing listens, the status is not 200, or the answer takes too long', async () => {
    const closed = createHttpServer();
    const port = await listen(closed);
    await new Promise((resolve) => closed.close(resolve));
    const env = (p: number) => ({ MATTER_SIDECAR_AUTH_TOKEN: TEST_TOKEN, MATTER_SIDECAR_PORT: String(p) });
    await expect(probeLiveness(env(port))).resolves.toBe(false);

    const failing = createHttpServer((_req, res) => {
      res.statusCode = 503;
      res.end();
    });
    servers.push(failing);
    await expect(probeLiveness(env(await listen(failing)))).resolves.toBe(false);

    const silent = createHttpServer(() => undefined);
    servers.push(silent);
    await expect(probeLiveness(env(await listen(silent)), 100)).resolves.toBe(false);
    silent.closeAllConnections();
  });

  it('throws on a configuration the sidecar itself would refuse', async () => {
    await expect(probeLiveness({})).rejects.toThrow('a service token is required');
  });
});
