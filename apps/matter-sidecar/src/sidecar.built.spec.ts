import { deriveSidecarCaCertificate } from '@attraccess/matter-contract/tls-identity';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { request as httpsRequest } from 'node:https';
import type { TLSSocket } from 'node:tls';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { COMPATIBILITY_TABLE } from '@attraccess/matter-contract';
import { http, validHeaders } from './testing/harness';
import { storedSecrets } from './testing/secrets';
import { StorageOwner } from './testing/storage-owner';

const root = resolve(__dirname, '../../..');
const TOKEN = 'built-test-token-0123456789abcdef0123456789';
const authorized = { authorization: `Bearer ${TOKEN}` };
const entry = join(root, 'dist/apps/matter-sidecar/main.js');
const healthcheckEntry = join(root, 'dist/apps/matter-sidecar/healthcheck.js');

/** Runs the bundled container health check and returns its exit code. */
function healthcheck(env: Record<string, string>): number | null {
  return spawnSync(process.execPath, [healthcheckEntry], { env: { PATH: process.env.PATH ?? '', ...env } }).status;
}

/** GET over HTTPS to 127.0.0.1 as `host.docker.internal`, trusting only `ca`; the status and the certificate fingerprint. */
function httpsGet(port: number, path: string, ca: string): Promise<{ status: number; fingerprint: string }> {
  return new Promise((resolveGet, reject) => {
    const req = httpsRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        servername: 'host.docker.internal',
        headers: { host: 'host.docker.internal' },
        ca,
        agent: false,
      },
      (res) => {
        res.resume();
        resolveGet({
          status: res.statusCode ?? 0,
          fingerprint: (res.socket as TLSSocket).getPeerCertificate().fingerprint256,
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}
const rootPackage = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

type Started = {
  child: ChildProcess;
  port: number;
  stdout: string[];
  stderr: string[];
  exited: Promise<number | null>;
};

// Only PATH and HOME are passed on: no Attraccess API, database or fabric configuration exists, and anything the process
// wrote would land in its working or home directory, which are the test's.
function start(env: Record<string, string>, cwd: string, nodeArgs: string[] = []): Started {
  const child = spawn(process.execPath, [...nodeArgs, entry], {
    cwd,
    env: { PATH: process.env.PATH ?? '', HOME: cwd, ...env },
  });
  const stdout: string[] = [];
  const stderr: string[] = [];
  child.stdout.on('data', (chunk) => stdout.push(String(chunk)));
  child.stderr.on('data', (chunk) => stderr.push(String(chunk)));
  const exited = new Promise<number | null>((resolveExit) => child.once('exit', (code) => resolveExit(code)));
  return { child, port: 0, stdout, stderr, exited };
}

async function ready(started: Started): Promise<number> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const match = /"port":(\d+)/.exec(started.stdout.join(''));
    if (match) return Number(match[1]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`sidecar did not start: ${started.stderr.join('')}`);
}

describe('built sidecar process', () => {
  let cwd: string;
  const children: ChildProcess[] = [];
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'matter-sidecar-'));
  });
  afterEach(() => {
    for (const child of children.splice(0)) child.kill('SIGKILL');
    rmSync(cwd, { recursive: true, force: true });
  });

  const launch = (env: Record<string, string> = { MATTER_SIDECAR_PORT: '0' }, nodeArgs: string[] = []) => {
    const started = start({ MATTER_SIDECAR_AUTH_TOKEN: TOKEN, ...env }, cwd, nodeArgs);
    children.push(started.child);
    return started;
  };

  it('starts on its own, loads the pinned matter.js and reports exact versions and Git revision', async () => {
    const started = launch();
    const port = await ready(started);
    const version = (await http(port, 'GET', '/version', { headers: authorized })).body;
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    expect(version.build.commit).toBe(head);
    expect(version.build.version).toBe(`${version.sidecar}+${head.slice(0, 12)}`);
    expect(version.matterJs).toBe(rootPackage.dependencies['@matter/main']);
    expect(version.matterJs).toBe(COMPATIBILITY_TABLE[0].matterJs);
    expect(version.sidecar).toBe(COMPATIBILITY_TABLE[0].sidecar);
    expect(version).toMatchObject({ wireVersion: 1 });
    const readiness = await http(port, 'GET', '/health/ready');
    expect(readiness.status).toBe(503);
    expect(readiness.body).toMatchObject({ status: 'starting', checks: { storage: false, matterPlatform: true } });
    expect(readdirSync(cwd)).toEqual([]);
    started.child.kill('SIGTERM');
    expect(await started.exited).toBe(0);
  });

  it('runs the fabric on the attached storage, writes nothing to disk and resumes it after a restart', async () => {
    const headers = { ...validHeaders(), ...authorized };
    const first = launch();
    const port = await ready(first);
    const storage = await StorageOwner.attach(port, { headers });
    const created = await http(port, 'POST', '/v1/fabric', {
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'Built' }),
    });
    expect(created.status).toBe(200);
    expect((await http(port, 'GET', '/health/ready')).status).toBe(200);
    first.child.kill('SIGTERM');
    expect(await first.exited).toBe(0);
    expect(storage.messages.at(-1)).toEqual({ type: 'detached' });

    const second = launch();
    const nextPort = await ready(second);
    await StorageOwner.attach(nextPort, { headers, backend: storage.backend });
    expect((await http(nextPort, 'GET', '/v1/fabric', { headers })).body).toEqual(created.body);
    second.child.kill('SIGTERM');
    expect(await second.exited).toBe(0);

    // No ~/.matter, no storage directory, no file at all.
    expect(readdirSync(cwd)).toEqual([]);
    const output = [first, second].map((run) => run.stdout.join('') + run.stderr.join('')).join('');
    const secrets = storedSecrets(storage.backend);
    expect(secrets.length).toBeGreaterThanOrEqual(9);
    for (const secret of secrets) expect(output).not.toContain(secret);
  });

  it.each(['SIGTERM', 'SIGINT'] as const)(
    'shuts down on %s, tolerates repeated signals and exits within the grace period',
    async (signal) => {
      const started = launch({ MATTER_SIDECAR_PORT: '0', MATTER_SIDECAR_SHUTDOWN_GRACE_MS: '2000' });
      await ready(started);
      const began = Date.now();
      started.child.kill(signal);
      started.child.kill(signal);
      started.child.kill('SIGTERM');
      expect(await started.exited).toBe(0);
      expect(Date.now() - began).toBeLessThan(5_000);
    },
  );

  it('treats a stop signal during startup as a normal stop, not a startup failure', async () => {
    const started = launch({ MATTER_SIDECAR_PORT: '0' }, ['--require', join(__dirname, 'testing/delay-listen.cjs')]);
    const deadline = Date.now() + 45_000;
    while (!started.stderr.join('').includes('listen delayed') && Date.now() < deadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    expect(started.stderr.join('')).toContain('listen delayed');
    started.child.kill('SIGTERM');
    expect(await started.exited).toBe(0);
    expect(started.stderr.join('')).not.toContain('could not start');
    expect(started.stdout.join('')).not.toContain('listening');
  });

  it('fails fast with an actionable message on invalid configuration', async () => {
    const started = launch({ MATTER_SIDECAR_PORT: 'banana' });
    expect(await started.exited).toBe(1);
    expect(started.stderr.join('')).toMatch(/MATTER_SIDECAR_PORT.*Fix the MATTER_SIDECAR_\* environment variables/s);
    expect(started.stderr.join('')).not.toMatch(/\n\s+at /);
    expect(started.stdout.join('')).not.toContain('listening');
  });

  it('refuses to start without a service token, naming the variable, and ends only itself', async () => {
    const started = start({ MATTER_SIDECAR_PORT: '0' }, cwd);
    children.push(started.child);
    expect(await started.exited).toBe(1);
    expect(started.stderr.join('')).toMatch(/MATTER_SIDECAR_AUTH_TOKEN: a service token is required/);
    expect(started.stdout.join('')).not.toContain('listening');
  });

  it('refuses a remote bind without allowed hosts', async () => {
    const started = launch({ MATTER_SIDECAR_PORT: '0', MATTER_SIDECAR_BIND_HOST: '0.0.0.0' });
    expect(await started.exited).toBe(1);
    expect(started.stderr.join('')).toMatch(/MATTER_SIDECAR_ALLOWED_HOSTS: required/);
  });

  it('serves a remote bind over TLS derived from the token, the same certificate after a restart', async () => {
    const env = {
      MATTER_SIDECAR_PORT: '0',
      MATTER_SIDECAR_BIND_HOST: '0.0.0.0',
      MATTER_SIDECAR_ALLOWED_HOSTS: 'host.docker.internal',
    };
    const fingerprints: string[] = [];
    for (let run = 0; run < 2; run += 1) {
      const started = launch(env);
      const port = await ready(started);
      expect(started.stdout.join('')).toContain('"tlsSource":"derived"');
      const answer = await httpsGet(port, '/health/live', deriveSidecarCaCertificate(TOKEN));
      expect(answer.status).toBe(200);
      fingerprints.push(answer.fingerprint);
      // The container health check verifies the same certificate.
      expect(healthcheck({ MATTER_SIDECAR_AUTH_TOKEN: TOKEN, ...env, MATTER_SIDECAR_PORT: String(port) })).toBe(0);
      // A client that derives the CA from another token refuses the sidecar.
      await expect(httpsGet(port, '/health/live', deriveSidecarCaCertificate(`${TOKEN}-other`))).rejects.toThrow(
        /self-signed certificate in certificate chain/,
      );
      started.child.kill('SIGTERM');
      expect(await started.exited).toBe(0);
      expect(started.stdout.join('') + started.stderr.join('')).not.toContain(TOKEN);
    }
    expect(fingerprints[1]).toBe(fingerprints[0]);
  });

  it('idles without a token when the container enables it: one log line, no port, a clean stop', async () => {
    const started = start({ MATTER_SIDECAR_PORT: '0', MATTER_SIDECAR_IDLE_WITHOUT_TOKEN: 'true' }, cwd);
    children.push(started.child);
    const deadline = Date.now() + 20_000;
    while (!started.stdout.join('').includes('idle') && Date.now() < deadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 20));
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
    expect(started.child.exitCode).toBeNull();
    const lines = started.stdout.join('').trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      level: 'warn',
      message: expect.stringMatching(/^Matter sidecar idle: set MATTER_SIDECAR_AUTH_TOKEN/),
    });
    expect(started.stderr.join('')).toBe('');
    expect(healthcheck({ MATTER_SIDECAR_IDLE_WITHOUT_TOKEN: 'true' })).toBe(0);
    started.child.kill('SIGTERM');
    expect(await started.exited).toBe(0);
  });

  it('answers 401 without the token and keeps the probes anonymous', async () => {
    const started = launch();
    const port = await ready(started);
    expect((await http(port, 'GET', '/version')).status).toBe(401);
    expect((await http(port, 'GET', '/health/live')).status).toBe(200);
    expect(started.stdout.join('') + started.stderr.join('')).not.toContain(TOKEN);
  });

  it('ends only itself when the port is already taken', async () => {
    const first = launch();
    const port = await ready(first);
    const second = launch({ MATTER_SIDECAR_PORT: String(port) });
    expect(await second.exited).toBe(1);
    expect(second.stderr.join('')).toMatch(/Set MATTER_SIDECAR_PORT to a free port\. Only the sidecar stopped/);
    expect(second.stderr.join('')).not.toMatch(/\n\s+at /); // no stack trace for an expected operational failure
    expect((await http(port, 'GET', '/health/live')).status).toBe(200);
  });
});
