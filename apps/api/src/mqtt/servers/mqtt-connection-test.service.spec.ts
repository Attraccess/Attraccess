import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import * as dns from 'node:dns';
import * as net from 'node:net';
import { FakeMqttServerStore } from '../fake-mqtt-server.store';
import { MqttServerUpdateChecks } from '../mqtt-server-update-checks';
import {
  BUSY_MESSAGE,
  MAX_CONCURRENT_LOOKUPS,
  MqttConnectionTestService,
  SAVED_PASSWORD_WITHHELD_MESSAGE,
  savedPasswordApplies,
} from './mqtt-connection-test.service';
import { BROKER_CLOSED_MESSAGE } from './mqtt-connection-test.network';
import { ClusterService } from '../../cluster/cluster.service';
import { MqttClientIds } from '../mqtt-client-ids';
import { MqttServerService } from './mqtt-server.service';
import {
  closedPort,
  createTestCertificate,
  ipv6LoopbackAvailable,
  startClosingListener,
  startTestBroker,
  type TestBroker,
  type TestCertificate,
} from './mqtt-test-broker.test-fixture';

jest.setTimeout(60_000);

describe('MqttConnectionTestService', () => {
  let store: FakeMqttServerStore;
  let service: MqttConnectionTestService;
  let brokers: TestBroker[];
  let certificates: TestCertificate;

  const encryption = {
    encrypt: (value: string) => `enc:${value}`,
    decryptIfEncrypted: (value: string) => value.replace(/^enc:/, ''),
  };
  const broker = async (options?: Parameters<typeof startTestBroker>[0]) => {
    const started = await startTestBroker(options);
    brokers.push(started);
    return started;
  };
  const statuses = (result: Awaited<ReturnType<MqttConnectionTestService['test']>>) =>
    Object.fromEntries(result.steps.map((step) => [step.step, step.status]));

  beforeAll(async () => {
    certificates = await createTestCertificate();
  });

  beforeEach(() => {
    store = new FakeMqttServerStore();
    const servers = new MqttServerService(
      store,
      encryption as never,
      { mqttServersTotal: { inc: jest.fn(), dec: jest.fn() } } as never,
      { emit: jest.fn() } as never,
      { record: jest.fn() } as never,
      new MqttServerUpdateChecks(),
    );
    service = new MqttConnectionTestService(
      servers,
      new MqttClientIds(new ClusterService(null, { instanceName: 'api-1' })),
    );
    brokers = [];
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await Promise.all(brokers.map((started) => started.close()));
  });

  it('passes every step against a plain broker and skips TLS', async () => {
    const { port, seen } = await broker();
    const result = await service.test({ host: '127.0.0.1', port, username: 'u', password: 'p' });

    expect(result).toMatchObject({ ok: true, failedStep: null });
    expect(statuses(result)).toEqual({ dns: 'ok', tcp: 'ok', tls: 'skipped', login: 'ok' });
    expect(result.steps.find((step) => step.step === 'tcp')?.durationMs).toEqual(expect.any(Number));
    expect(seen).toEqual([expect.objectContaining({ username: 'u', password: 'p' })]);
  });

  it('resolves a host name and says what it found', async () => {
    const { port } = await broker();
    const result = await service.test({ host: 'localhost', port });

    expect(result.ok).toBe(true);
    expect(result.steps[0].message).toMatch(/^Resolved to /);
  });

  it('fails at DNS for a host that does not resolve', async () => {
    const result = await service.test({ host: 'broker.invalid', port: 1883 });

    expect(result).toMatchObject({ ok: false, failedStep: 'dns' });
    expect(statuses(result)).toEqual({ dns: 'failed', tcp: 'not_run', tls: 'not_run', login: 'not_run' });
    expect(result.steps[0].message).toMatch(/ENOTFOUND|EAI_AGAIN/);
  });

  it('fails at TCP for a closed port', async () => {
    const result = await service.test({ host: '127.0.0.1', port: await closedPort() });

    expect(result).toMatchObject({ ok: false, failedStep: 'tcp' });
    expect(result.steps[1].message).toContain('ECONNREFUSED');
  });

  it('fails at TLS when the listener is plain', async () => {
    const { port } = await broker();
    const result = await service.test({ host: '127.0.0.1', port, useTls: true });

    expect(result).toMatchObject({ ok: false, failedStep: 'tls' });
    expect(statuses(result)).toMatchObject({ dns: 'ok', tcp: 'ok', tls: 'failed', login: 'not_run' });
  });

  describe('with TLS', () => {
    it('works with the CA of the broker, reached by name', async () => {
      const { port } = await broker({ tls: certificates });
      const result = await service.test({ host: 'localhost', port, useTls: true, caCert: certificates.caPem });

      expect(result).toMatchObject({ ok: true, failedStep: null });
      expect(statuses(result)).toEqual({ dns: 'ok', tcp: 'ok', tls: 'ok', login: 'ok' });
    });

    it('fails at TLS for a certificate nobody trusts', async () => {
      const { port } = await broker({ tls: certificates });
      const result = await service.test({ host: 'localhost', port, useTls: true });

      expect(result).toMatchObject({ ok: false, failedStep: 'tls' });
      expect(result.steps[2].message).toMatch(/unable to verify|self.signed|issuer/i);
    });

    it('fails at TLS for a certificate of another host, and passes with the right server name', async () => {
      const { port } = await broker({ tls: certificates });
      const base = { host: '127.0.0.1', port, useTls: true, caCert: certificates.caPem };

      const wrong = await service.test({ ...base, tlsServername: 'other.example' });
      expect(wrong).toMatchObject({ ok: false, failedStep: 'tls' });
      expect(wrong.steps[2].message).toMatch(/altnames|does not match/i);

      expect((await service.test({ ...base, tlsServername: 'localhost' })).ok).toBe(true);
    });

    it('fails at TLS for an expired certificate', async () => {
      const expired = await createTestCertificate(new Date(Date.now() - 86_400_000));
      const { port } = await broker({ tls: expired });
      const result = await service.test({ host: 'localhost', port, useTls: true, caCert: expired.caPem });

      expect(result).toMatchObject({ ok: false, failedStep: 'tls' });
      expect(result.steps[2].message).toMatch(/expired/i);
    });

    it('goes on past an untrusted certificate when verification is skipped', async () => {
      const { port } = await broker({ tls: certificates });
      const result = await service.test({ host: 'localhost', port, useTls: true, tlsInsecure: true });

      expect(result.ok).toBe(true);
      expect(result.steps[2].message).toContain('not verified');
    });
  });

  it.each([
    [4, 'Bad username or password'],
    [5, 'Not authorized'],
  ])('fails at login with the reason of the broker (code %s)', async (returnCode, reason) => {
    const { port } = await broker({ returnCode });
    const result = await service.test({ host: '127.0.0.1', port, username: 'u', password: 'wrong' });

    expect(result).toMatchObject({ ok: false, failedStep: 'login' });
    expect(statuses(result)).toMatchObject({ dns: 'ok', tcp: 'ok', tls: 'skipped', login: 'failed' });
    expect(result.steps[3].message).toContain(reason);
  });

  it('gives up on a broker that never answers the login after 5 s', async () => {
    const silent = net.createServer((socket) => socket.on('error', () => undefined).resume());
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    try {
      const started = Date.now();
      const result = await service.test({ host: '127.0.0.1', port: (silent.address() as net.AddressInfo).port });

      expect(result).toMatchObject({ ok: false, failedStep: 'login' });
      expect(result.steps[3].message).toContain('ETIMEDOUT');
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      await new Promise((resolve) => silent.close(resolve));
    }
  });

  it('fails the login at once when the broker closes the connection without a CONNACK', async () => {
    const closing = await startClosingListener();
    try {
      const started = Date.now();
      const result = await service.test({ host: '127.0.0.1', port: closing.port });

      expect(result).toMatchObject({ ok: false, failedStep: 'login' });
      expect(result.steps[3].message).toBe(BROKER_CLOSED_MESSAGE);
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      await closing.close();
    }
  });

  it('tests an IPv6 address in brackets, as the live connection URL needs it', async () => {
    // A host without IPv6 (some CI containers) has nothing to test here.
    if (!(await ipv6LoopbackAvailable())) return;
    const { port, seen } = await broker({ host: '::1' });
    const result = await service.test({ host: '[::1]', port, username: 'u', password: 'p' });

    expect(result).toMatchObject({ ok: true, failedStep: null });
    expect(result.steps[0].message).toBe('::1 is an IP address');
    expect(result.steps[1].message).toBe(`Connected to [::1]:${port}`);
    expect(seen).toHaveLength(1);
  });

  it('logs in to the address the TCP step reached instead of resolving the name again', async () => {
    const { port } = await broker();
    const lookup = jest.spyOn(dns.promises, 'lookup');
    const result = await service.test({ host: 'localhost', port });

    expect(result.ok).toBe(true);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  describe('DNS lookups at once', () => {
    it(`answers 429 while ${MAX_CONCURRENT_LOOKUPS} lookups run, and takes tests again once one settles`, async () => {
      const { port } = await broker();
      const pending: Array<(addresses: dns.LookupAddress[]) => void> = [];
      jest
        .spyOn(dns.promises, 'lookup')
        .mockImplementation(
          () => new Promise((resolve) => pending.push(resolve as (addresses: dns.LookupAddress[]) => void)) as never,
        );
      const running = Array.from({ length: MAX_CONCURRENT_LOOKUPS }, () =>
        service.test({ host: 'broker.example', port }),
      );
      while (pending.length < MAX_CONCURRENT_LOOKUPS) await new Promise((resolve) => setImmediate(resolve));

      const refused = await service.test({ host: 'broker.example', port }).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(HttpException);
      expect((refused as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect((refused as HttpException).message).toBe(BUSY_MESSAGE);
      // An IP address needs no lookup.
      expect((await service.test({ host: '127.0.0.1', port })).ok).toBe(true);

      pending.forEach((resolve) => resolve([{ address: '127.0.0.1', family: 4 }]));
      expect((await Promise.all(running)).map((result) => result.ok)).toEqual([true, true]);
      const next = service.test({ host: 'broker.example', port });
      while (pending.length < MAX_CONCURRENT_LOOKUPS + 1) await new Promise((resolve) => setImmediate(resolve));
      pending.at(-1)?.([{ address: '127.0.0.1', family: 4 }]);
      expect((await next).ok).toBe(true);
    });
  });

  it('logs in with a client ID of its own, so the live connection stays', async () => {
    const { port, seen } = await broker();
    await service.test({ host: '127.0.0.1', port, clientId: 'attraccess-live' });
    await service.test({ host: '127.0.0.1', port });
    await service.test({
      host: '127.0.0.1',
      port,
      clientId: 'workshop',
      clientIdMode: 'with_server_name',
    });

    expect(seen[0].clientId).toMatch(/^attraccess-live-test-[0-9a-f]{8}$/);
    expect(seen[1].clientId).toMatch(/^attraccess-[0-9a-f]{12}-test-[0-9a-f]{8}$/);
    expect(seen[2].clientId).toMatch(/^workshop-api-1-test-[0-9a-f]{8}$/);
  });

  it('writes nothing', async () => {
    const { port } = await broker();
    await service.test({ host: '127.0.0.1', port });
    expect(await store.listServers()).toEqual([]);
  });

  describe('the password of a saved server', () => {
    let port: number;
    let serverId: number;
    let seen: TestBroker['seen'];

    beforeEach(async () => {
      ({ port, seen } = await broker());
      serverId = (
        await store.createServer({ name: 'S', host: '127.0.0.1', port, username: 'u', password: 'enc:s3cr3t-saved-pw' })
      ).id;
    });

    it('is used when the request has none', async () => {
      await service.test({ host: '127.0.0.1', port, username: 'u', serverId });
      expect(seen[0].password).toBe('s3cr3t-saved-pw');
    });

    it('gives way to a typed one', async () => {
      await service.test({ host: '127.0.0.1', port, username: 'u', serverId, password: 'typed' });
      expect(seen[0].password).toBe('typed');
    });

    it('is not used when the request clears it', async () => {
      await service.test({ host: '127.0.0.1', port, username: 'u', serverId, clearPassword: true });
      expect(seen[0].password).toBeNull();
    });

    it('is looked up for a server that exists only', async () => {
      await expect(service.test({ host: '127.0.0.1', port, serverId: 999 })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('is not sent to another port: the login fails unsent after DNS and TCP ran', async () => {
      const other = await broker();
      const result = await service.test({ host: '127.0.0.1', port: other.port, username: 'u', serverId });

      expect(result).toMatchObject({ ok: false, failedStep: 'login' });
      expect(statuses(result)).toEqual({ dns: 'ok', tcp: 'ok', tls: 'skipped', login: 'failed' });
      expect(result.steps[3].message).toBe(SAVED_PASSWORD_WITHHELD_MESSAGE);
      expect(other.seen).toEqual([]);
      expect(seen).toEqual([]);
    });

    it('is not sent to another host name, even one that reaches the same broker', async () => {
      const result = await service.test({ host: 'localhost', port, username: 'u', serverId });

      expect(result).toMatchObject({ ok: false, failedStep: 'login' });
      expect(result.steps[3].message).toBe(SAVED_PASSWORD_WITHHELD_MESSAGE);
      expect(seen).toEqual([]);
    });

    it('is not sent when the request turns TLS on for the saved plain address', async () => {
      const result = await service.test({ host: '127.0.0.1', port, username: 'u', serverId, useTls: true });
      expect(result.failedStep).toBe('tls');
      expect(seen).toEqual([]);
    });

    it('is sent to the saved TLS settings, and only to them', async () => {
      const tlsBroker = await broker({ tls: certificates });
      const saved = { host: 'localhost', port: tlsBroker.port, useTls: true, caCert: certificates.caPem };
      const tlsServerId = (await store.createServer({ name: 'T', ...saved, username: 'u', password: 'enc:tls' })).id;

      expect((await service.test({ ...saved, username: 'u', serverId: tlsServerId })).ok).toBe(true);
      expect(tlsBroker.seen.map((connect) => connect.password)).toEqual(['tls']);

      const looser = await service.test({ ...saved, username: 'u', serverId: tlsServerId, tlsInsecure: true });
      expect(looser.steps[3].message).toBe(SAVED_PASSWORD_WITHHELD_MESSAGE);
      expect(tlsBroker.seen).toHaveLength(1);
    });

    it('never appears in the result', async () => {
      const ok = await service.test({ host: '127.0.0.1', port, username: 'u', serverId });
      const refusing = await broker({ returnCode: 4 });
      const failed = await service.test({ host: '127.0.0.1', port: refusing.port, password: 'typed-secret' });
      const withheld = await service.test({ host: '127.0.0.1', port: refusing.port, username: 'u', serverId });

      expect(ok.ok).toBe(true);
      expect(failed.failedStep).toBe('login');
      expect(JSON.stringify([ok, withheld])).not.toContain('s3cr3t-saved-pw');
      expect(JSON.stringify(failed)).not.toContain('typed-secret');
    });
  });

  describe('savedPasswordApplies', () => {
    const saved = {
      host: 'broker.example',
      port: 8883,
      useTls: true,
      caCert: 'CA',
      tlsServername: 'name.example',
      tlsInsecure: false,
    };
    const same = { ...saved, host: ' broker.example ' };

    it('applies to the saved address and TLS settings', () => {
      expect(savedPasswordApplies(same, saved)).toBe(true);
      expect(savedPasswordApplies({ ...same, tlsInsecure: true }, { ...saved, tlsInsecure: true })).toBe(true);
      // Stricter verification than saved is fine.
      expect(savedPasswordApplies({ ...same, tlsInsecure: false }, { ...saved, tlsInsecure: true })).toBe(true);
    });

    it('ignores TLS details while TLS is off on both sides', () => {
      const plain = { ...saved, useTls: false };
      expect(savedPasswordApplies({ ...same, useTls: false, caCert: 'other', tlsInsecure: true }, plain)).toBe(true);
    });

    it.each([
      ['host', { host: 'evil.example' }],
      ['port', { port: 8884 }],
      ['TLS switched off', { useTls: false }],
      ['CA certificate', { caCert: 'other CA' }],
      ['CA certificate removed', { caCert: undefined }],
      ['certificate host name', { tlsServername: 'evil.example' }],
      ['certificate host name removed', { tlsServername: undefined }],
      ['verification skipped', { tlsInsecure: true }],
    ])('does not apply with another %s', (_kind, change) => {
      expect(savedPasswordApplies({ ...same, ...change }, saved)).toBe(false);
    });

    it('does not apply when TLS is turned on for a plain server', () => {
      expect(savedPasswordApplies({ ...same, useTls: true }, { ...saved, useTls: false })).toBe(false);
    });
  });
});
