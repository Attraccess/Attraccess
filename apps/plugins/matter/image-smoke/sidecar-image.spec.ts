import {
  COMPATIBILITY_TABLE,
  HEADER_WIRE_VERSION,
  WIRE_VERSION,
  buildRequestHeaders,
} from '@attraccess/matter-contract';
import { deriveSidecarCaCertificate } from '@attraccess/matter-contract/tls-identity';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { request } from 'node:https';
import { createServer, type AddressInfo } from 'node:net';
import { SidecarConnection } from '../backend/client/connection';
import { readDeploymentConnection } from '../backend/connection/deployment-config';

// The real image, started the way the shipped manifests start it, against the plugin's own connection code with the
// configuration a deployment provides (URL + token, the CA derived from the token). Docker publishes the port to
// loopback instead of host networking, so the test also runs on Docker Desktop; the sidecar binds 0.0.0.0 either way.
const IMAGE = process.env.MATTER_SIDECAR_IMAGE ?? 'attraccess/matter-sidecar:local';
const entry = COMPATIBILITY_TABLE[0];
const HOST_VERSION = '2.1.0';
const TOKEN = randomBytes(36).toString('base64');

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const containers = new Set<string>();

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** Starts the image like the manifests do (bind 0.0.0.0, TLS derived from the token, the image's own health check). */
function run(port: number, env: Record<string, string> = { MATTER_SIDECAR_AUTH_TOKEN: TOKEN }): string {
  const name = `matter-sidecar-smoke-${randomUUID().slice(0, 8)}`;
  const flags = Object.entries({ MATTER_SIDECAR_DCL_REFRESH: 'false', ...env }).flatMap(([k, v]) => [
    '-e',
    `${k}=${v}`,
  ]);
  docker(
    'run',
    '-d',
    '--name',
    name,
    '-p',
    `127.0.0.1:${port}:8581`,
    '--health-interval=1s',
    '--memory=512m',
    '--restart=unless-stopped',
    ...flags,
    IMAGE,
  );
  containers.add(name);
  return name;
}

const inspect = (name: string, format: string) => docker('inspect', '--format', format, name);
/** stdout and stderr: fatal paths write to stderr. */
const logs = (name: string) => {
  const result = spawnSync('docker', ['logs', name], { encoding: 'utf8' });
  return `${result.stdout}${result.stderr}`;
};

async function until<T>(read: () => T, done: (value: T) => boolean, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`timed out; last value: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** The plugin's connection, configured from the environment a deployment provides. */
function connect(port: number, pluginVersion = entry.plugin): SidecarConnection {
  const deployment = readDeploymentConnection({
    MATTER_SIDECAR_URL: `https://127.0.0.1:${port}`,
    MATTER_SIDECAR_AUTH_TOKEN: TOKEN,
  });
  if (!deployment.provided || !deployment.client) throw new Error(`no client: ${JSON.stringify(deployment)}`);
  const connection = new SidecarConnection({
    hostVersion: HOST_VERSION,
    pluginVersion,
    logger: { debug: () => undefined, warn: () => undefined },
  });
  connection.configure(deployment.client);
  return connection;
}

/** One raw versioned request with the given release headers, verified with the derived CA. */
function capabilities(port: number, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: '/v1/capabilities',
        ca: deriveSidecarCaCertificate(TOKEN),
        headers,
        agent: false,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

const releaseHeaders = (overrides: { pluginVersion?: string } = {}) =>
  buildRequestHeaders({
    attraccessVersion: HOST_VERSION,
    pluginVersion: overrides.pluginVersion ?? entry.plugin,
    sidecarVersion: entry.sidecar,
    correlationId: randomUUID(),
    token: TOKEN,
  });

afterAll(() => {
  for (const name of containers) execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
});

describe('Matter sidecar image', () => {
  it('runs as a non-root user and ships no token', () => {
    expect(docker('run', '--rm', '--entrypoint', 'id', IMAGE, '-u')).not.toBe('0');
    const env = docker('image', 'inspect', '--format', '{{json .Config.Env}}', IMAGE);
    expect(env).not.toMatch(/MATTER_SIDECAR_AUTH_TOKEN[^"]*=[^"]/);
    expect(JSON.parse(inspect(IMAGE, '{{json .Config.Labels}}'))).toHaveProperty(['org.opencontainers.image.revision']);
  });

  it('starts healthy and the plugin connects with only the URL and the token; restarts keep the connection', async () => {
    const port = await freePort();
    let name = run(port);
    const connection = connect(port);
    try {
      await until(
        () => connection.status(),
        (status) => status.state === 'connected',
      );
      expect(connection.status().sidecar).toMatchObject({ matterJs: entry.matterJs, wireVersion: WIRE_VERSION });
      await until(
        () => inspect(name, '{{.State.Health.Status}}'),
        (health) => health === 'healthy',
      );

      // Missing sidecar: the plugin degrades to unavailable without throwing, and recovers when it returns.
      docker('stop', name);
      await until(
        () => connection.status(),
        (status) => status.state === 'degraded' && status.reason === 'unavailable',
      );
      docker('start', name);
      await until(
        () => connection.status(),
        (status) => status.state === 'connected',
        90_000,
      );

      // Recreate, as an image upgrade does (this test has only one image, so it is no version change): the container
      // is replaced by a new one; no manual step, the plugin reconnects.
      expect(logs(name)).not.toContain(TOKEN);
      docker('rm', '-f', name);
      containers.delete(name);
      name = run(port);
      await until(
        () => connection.status(),
        (status) => status.state === 'connected',
        90_000,
      );
      expect(logs(name)).not.toContain(TOKEN);
    } finally {
      connection.stop();
    }
  });

  it('refuses a plugin of another release line (409) or wire version (426); the sidecar keeps running', async () => {
    const port = await freePort();
    const name = run(port);
    const mismatched = connect(port, '0.4.0');
    try {
      await until(
        () => inspect(name, '{{.State.Health.Status}}'),
        (health) => health === 'healthy',
      );
      await until(
        () => mismatched.status(),
        (status) => status.state === 'degraded' && status.reason === 'incompatible',
      );
      expect(await capabilities(port, releaseHeaders({ pluginVersion: '0.4.0' }))).toBe(409);
      expect(await capabilities(port, { ...releaseHeaders(), [HEADER_WIRE_VERSION]: '999' })).toBe(426);
      expect(await capabilities(port, releaseHeaders())).toBe(200);
      expect(inspect(name, '{{.State.Running}}')).toBe('true');
    } finally {
      mismatched.stop();
    }
  });

  it('stops cleanly within the grace period', async () => {
    const name = run(await freePort());
    await until(
      () => logs(name),
      (output) => output.includes('"listening"'),
    );
    const began = Date.now();
    docker('stop', '--time', '15', name);
    expect(Date.now() - began).toBeLessThan(15_000);
    expect(inspect(name, '{{.State.ExitCode}}')).toBe('0');
  });

  // Started with --restart=unless-stopped like the manifests, so a crash would show as a restart.
  it('idles without a token: one actionable line, healthy, no restart loop, a clean stop', async () => {
    const name = run(await freePort(), {});
    await until(
      () => inspect(name, '{{.State.Health.Status}}'),
      (health) => health === 'healthy',
    );
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(inspect(name, '{{.State.Running}} {{.RestartCount}}')).toBe('true 0');
    const lines = logs(name).trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Matter sidecar idle: set MATTER_SIDECAR_AUTH_TOKEN');
    docker('stop', name);
    expect(inspect(name, '{{.State.ExitCode}}')).toBe('0');
  });
});
