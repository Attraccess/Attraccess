import { NotFoundException } from '@nestjs/common';
import * as net from 'node:net';
import { FakeMqttServerStore } from '../fake-mqtt-server.store';
import { MqttConnectionTestService } from './mqtt-connection-test.service';
import {
  closedPort,
  createTestCertificate,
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
    service = new MqttConnectionTestService(store, encryption as never);
    brokers = [];
  });

  afterEach(async () => {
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

  it('logs in with a client ID of its own, so the live connection stays', async () => {
    const { port, seen } = await broker();
    await service.test({ host: '127.0.0.1', port, clientId: 'attraccess-live' });
    await service.test({ host: '127.0.0.1', port });

    expect(seen[0].clientId).toMatch(/^attraccess-live-test-[0-9a-f]{8}$/);
    expect(seen[1].clientId).toMatch(/^attraccess-test-[0-9a-f]{8}$/);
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
        await store.createServer({ name: 'S', host: '127.0.0.1', port, username: 'u', password: 'enc:saved' })
      ).id;
    });

    it('is used when the request has none', async () => {
      await service.test({ host: '127.0.0.1', port, username: 'u', serverId });
      expect(seen[0].password).toBe('saved');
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
  });
});
