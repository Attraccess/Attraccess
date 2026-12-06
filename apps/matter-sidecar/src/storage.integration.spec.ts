import {
  storageServerMessageSchema,
  STORAGE_PATH,
  type CommissioningSession,
  type StorageOperation,
} from '@attraccess/matter-contract';
import { WebSocket } from 'ws';
import { loadMatterPlatform } from './matter-platform';
import { advanceCounters, COUNTER_MARGIN, readNextNodeId } from './storage/records';
import { MemoryStorageBackend } from './storage/backend';
import { startCommissioningRig, type CommissioningRig } from './testing/commissioning';
import { expectOk } from './testing/expect-ok';
import { http, startSidecar, upgradeStatus, validHeaders, type Running } from './testing/harness';
import { freeUdpPort } from './testing/ports';
import { StorageOwner } from './testing/storage-owner';
import {
  commissionVirtualDevice,
  onlinePeer,
  startVirtualDevice,
  toggleDevice,
  useLoopbackMdns,
  type VirtualDevice,
} from './testing/virtual-device';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromJson, toJson } from '@matter/main';

jest.setTimeout(180_000);

const get = (running: Running, path: string) => http(running.port, 'GET', path, { headers: validHeaders() });
const send = (owner: StorageOwner, message: unknown) => owner.socket.send(JSON.stringify(message));
const groupCounter = async (backend: MemoryStorageBackend) =>
  fromJson((await backend.get(['controller', 'sessions'], 'groupDataCounter')) as string) as number;

describe('the storage channel (real matter.js controller and virtual light)', () => {
  let restoreMdns: () => void;
  beforeAll(() => (restoreMdns = useLoopbackMdns()));
  afterAll(() => restoreMdns());

  const stoppers: (() => Promise<unknown>)[] = [];
  const directories: string[] = [];
  afterEach(async () => {
    for (const stop of stoppers.splice(0).reverse()) await stop().catch(() => undefined);
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  async function sidecar(overrides: Parameters<typeof startSidecar>[0] = {}): Promise<Running> {
    const started = await startSidecar(overrides, { loadPlatform: (context) => loadMatterPlatform(context) });
    stoppers.push(() => started.stop());
    return started;
  }
  async function rig(): Promise<CommissioningRig> {
    const started = await startCommissioningRig({ tuning: { commissioning: { trustTestPaa: true } } });
    stoppers.push(() => started.stop());
    return started;
  }
  async function device(): Promise<VirtualDevice> {
    const directory = mkdtempSync(join(tmpdir(), 'matter-storage-'));
    directories.push(directory);
    const started = await startVirtualDevice(directory, await freeUdpPort());
    stoppers.push(() => started.stop());
    return started;
  }
  const controllerOf = (running: CommissioningRig) => {
    const controller = running.platform().fabric?.controller;
    if (!controller) throw new Error('the controller is not running');
    return controller;
  };

  describe('without attached storage', () => {
    it('runs no Matter: operations answer a retryable 503 and the sidecar is alive but not ready', async () => {
      const running = await sidecar();

      for (const [method, path, body] of [
        ['GET', '/v1/fabric'],
        ['POST', '/v1/fabric', { label: 'Attraccess' }],
        ['GET', '/v1/nodes'],
        ['GET', '/v1/state'],
        ['POST', '/v1/commissioning/sessions', { setupCode: '34970112332' }],
      ] as const) {
        const answer = await http(running.port, method, path, {
          headers: { ...validHeaders(), 'content-type': 'application/json' },
          body: body && JSON.stringify(body),
        });
        expect({ path, status: answer.status, error: answer.body.error }).toMatchObject({
          path,
          status: 503,
          error: { code: 'storage_unavailable', retryable: true },
        });
      }
      const ready = await get(running, '/health/ready');
      expect(ready.status).toBe(503);
      expect(ready.body.checks).toMatchObject({ storage: false, matterPlatform: true, transport: true });
      expect((await get(running, '/health/live')).status).toBe(200);
    });

    it('is not ready while a connection has not sent attach', async () => {
      const running = await sidecar();
      const owner = await StorageOwner.connect(running.port);
      expect((await get(running, '/health/ready')).body.checks.storage).toBe(false);
      send(owner, { type: 'attach', wireVersion: 1 });
      await owner.until(() => owner.messages.some((message) => message.type === 'attached'));
      const ready = await get(running, '/health/ready');
      expect([ready.status, ready.body.checks.storage]).toEqual([200, true]);
    });
  });

  describe('pause and resume', () => {
    it.each([
      ['detaches', (owner: StorageOwner) => owner.detach()],
      ['vanishes', (owner: StorageOwner) => owner.drop()],
    ])('pauses when the owner %s and resumes the fabric and its node without a sidecar restart', async (_how, end) => {
      const light = await device();
      const running = await rig();
      const session = await running.commission(light.codes.qr);
      expect(session.state).toBe('succeeded');
      const nodeId = session.nodeId as string;
      const fabric = (await running.call('GET', '/v1/fabric')).body;
      await toggleDevice(controllerOf(running), nodeId);
      expect(light.isOn()).toBe(true);

      await end(running.storage);
      await running.storage.until(() => running.platform().fabric?.controller === undefined);
      expect((await running.call('GET', '/v1/nodes')).body.error.code).toBe('storage_unavailable');
      expect((await get(running, '/health/ready')).status).toBe(503);

      const again = await StorageOwner.attach(running.port, { backend: running.storage.backend });

      expect(again.messages.at(-1)).toEqual({ type: 'attached', fabric });
      expect((await get(running, '/health/ready')).status).toBe(200);
      const nodes = expectOk(running, await running.call('GET', '/v1/nodes')).nodes;
      expect(nodes).toMatchObject([
        { nodeId, uniqueId: 'virtual-1', productName: 'Virtual light', attestation: { status: 'verified' } },
      ]);
      await toggleDevice(controllerOf(running), nodeId);
      expect(light.isOn()).toBe(false);
    });

    it('ends a running commissioning as interrupted when the storage goes away', async () => {
      const running = await startCommissioningRig({
        tuning: { commissioning: { trustTestPaa: true, discoveryTimeoutMs: 120_000 } },
      });
      stoppers.push(() => running.stop());
      const started = expectOk(
        running,
        await running.call('POST', '/v1/commissioning/sessions', { setupCode: '34970112332' }),
      );

      await running.storage.detach();

      const session = running.platform().commissioning?.get(started.sessionId) as CommissioningSession;
      expect(session).toMatchObject({ state: 'failed', failure: { code: 'interrupted' } });
    });
  });

  describe('a failing storage', () => {
    it('drops the channel and pauses Matter; a working owner resumes it', async () => {
      const running = await sidecar();
      let broken = false;
      const failing = (request: StorageOperation) => broken && request.op === 'values';
      const owner = await StorageOwner.attach(running.port, { failing });
      expectOk(
        running,
        await http(running.port, 'POST', '/v1/fabric', {
          headers: { ...validHeaders(), 'content-type': 'application/json' },
          body: JSON.stringify({ label: 'Attraccess' }),
        }),
      );
      broken = true;

      // The node list reads the attestation records.
      const failed = await get(running, '/v1/nodes');

      expect([failed.status, failed.body.error.code]).toEqual([503, 'storage_unavailable']);
      await owner.until(() => owner.closed);
      expect((await get(running, '/v1/fabric')).body.error.code).toBe('storage_unavailable');
      broken = false;
      await StorageOwner.attach(running.port, { backend: owner.backend });
      expect((await get(running, '/v1/fabric')).body.state).toBe('initialized');
    });

    it('does not attach a storage that fails while attaching', async () => {
      const running = await sidecar();
      // The owner is told why (not just disconnected), so the plugin can report a failed storage.
      await expect(StorageOwner.attach(running.port, { failing: () => true })).rejects.toThrow(
        'attach failed: storage_unavailable',
      );
      expect((await get(running, '/health/ready')).status).toBe(503);
      await StorageOwner.attach(running.port);
      expect((await get(running, '/health/ready')).status).toBe(200);
    });
  });

  describe('ownership', () => {
    it('has one owner: a second one is refused until the first disconnects', async () => {
      const running = await sidecar();
      const first = await StorageOwner.attach(running.port);
      await expect(StorageOwner.connect(running.port)).rejects.toThrow('storage_owned');
      const refused = await upgradeStatus(running.port, validHeaders(), STORAGE_PATH);
      expect(refused).toMatchObject({ status: 409, body: { error: { code: 'storage_owned', retryable: false } } });

      await first.drop();
      // The sidecar notices the closed socket a moment after the client does.
      let second: StorageOwner | undefined;
      for (let attempt = 0; !second; attempt += 1) {
        second = await StorageOwner.attach(running.port, { backend: first.backend }).catch((error: Error) => {
          if (attempt > 50 || error.message !== 'storage_owned') throw error;
          return new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 100));
        });
      }
      expect((await get(running, '/health/ready')).status).toBe(200);
    });

    it('refuses without a token, from a browser and from another release, like every other request', async () => {
      const running = await sidecar();
      const code = async (headers: Record<string, string>) =>
        (await upgradeStatus(running.port, headers, STORAGE_PATH)).body.error.code;
      expect(await code(validHeaders({ authorization: undefined }))).toBe('unauthorized');
      expect(await code({ ...validHeaders(), origin: 'http://evil.example' })).toBe('forbidden_origin');
      expect(await code(validHeaders({ 'x-matter-wire-version': '2' }))).toBe('unsupported_wire_version');
      expect(await code(validHeaders({ 'x-matter-plugin-version': '9.9.9' }))).toBe('incompatible_release');
    });

    it('refuses plain HTTP on a non-loopback address even where insecure remote access is allowed', async () => {
      const running = await sidecar({ insecureRemote: true });
      const refused = await upgradeStatus(running.port, validHeaders(), STORAGE_PATH);
      expect(refused).toMatchObject({ status: 403, body: { error: { code: 'insecure_transport' } } });
      await expect(StorageOwner.connect(running.port)).rejects.toThrow('insecure_transport');
    });

    it('also refuses the operations that carry setup codes there', async () => {
      const running = await sidecar({ insecureRemote: true });
      const refused = await http(running.port, 'POST', '/v1/commissioning/sessions', {
        headers: { ...validHeaders(), 'content-type': 'application/json' },
        body: JSON.stringify({ setupCode: '34970112332' }),
      });
      expect([refused.status, refused.body.error.code]).toEqual([403, 'insecure_transport']);
      expect((await get(running, '/v1/fabric')).body.error.code).toBe('storage_unavailable');
    });

    it.each([
      ['garbage', 'not json'],
      ['an unknown message', JSON.stringify({ type: 'take' })],
      ['another wire version', JSON.stringify({ type: 'attach', wireVersion: 2 })],
    ])('closes a connection that sends %s', async (_name, message) => {
      const running = await sidecar();
      const owner = await StorageOwner.connect(running.port);
      owner.socket.send(message);
      await owner.until(() => owner.closed);
      expect(owner.messages).toMatchObject([{ type: 'error', error: { code: 'validation_failed' } }]);
      await StorageOwner.attach(running.port);
    });

    it('closes a connection that attaches twice, pausing Matter', async () => {
      const running = await sidecar();
      const owner = await StorageOwner.attach(running.port);
      send(owner, { type: 'attach', wireVersion: 1 });
      await owner.until(() => owner.closed);
      expect((await get(running, '/health/ready')).status).toBe(503);
    });

    it('drops a connection that answers a request with something else', async () => {
      const running = await sidecar();
      const socket = new WebSocket(`ws://127.0.0.1:${running.port}${STORAGE_PATH}`, { headers: validHeaders() });
      const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
      socket.on('message', (data) => {
        const message = JSON.parse(String(data));
        if (message.type === 'request')
          socket.send(JSON.stringify({ type: 'response', id: message.id, result: { nonsense: true } }));
      });
      socket.on('open', () => socket.send(JSON.stringify({ type: 'attach', wireVersion: 1 })));
      await closed;
      expect((await get(running, '/health/ready')).status).toBe(503);
    });
  });

  describe('what the sidecar stores', () => {
    it('sends only contract messages, and keeps the attestation record with the node', async () => {
      const light = await device();
      const running = await rig();
      const session = await running.commission(light.codes.qr);
      const nodeId = session.nodeId as string;
      await running.storage.detach();
      // The plugin validates every message against these schemas.
      expect(running.storage.messages.length).toBeGreaterThan(10);
      for (const message of running.storage.messages) {
        expect(storageServerMessageSchema.safeParse(message).error).toBeUndefined();
      }
      const { backend } = running.storage;
      expect(fromJson((await backend.get(['attraccess', 'attestation'], nodeId)) as string)).toMatchObject({
        status: 'verified',
      });
      expect(await readNextNodeId(backend)).toBe(Number(nodeId) + 1);

      await StorageOwner.attach(running.port, { backend });
      expectOk(running, await running.call('DELETE', `/v1/nodes/${nodeId}`, { force: true }));
      expect(await backend.get(['attraccess', 'attestation'], nodeId)).toBeNull();
    });
  });

  describe('counters', () => {
    it('advances the group counter and the node ID allocator on every attach', async () => {
      const running = await sidecar();
      const backend = new MemoryStorageBackend();
      await backend.commit([
        { type: 'set', context: ['controller', 'sessions'], values: { groupDataCounter: toJson(7) } },
      ]);
      const first = await StorageOwner.attach(running.port, { backend });
      const nodeId = await readNextNodeId(backend);
      const counter = await groupCounter(backend);
      expect(counter).toBeGreaterThanOrEqual(7 + COUNTER_MARGIN);
      await first.detach();
      await StorageOwner.attach(running.port, { backend });
      expect(await readNextNodeId(backend)).toBeGreaterThan(nodeId);
      expect(await groupCounter(backend)).toBeGreaterThanOrEqual(counter + COUNTER_MARGIN);
    });

    it('never reuses a node ID or a group counter after an older storage snapshot is restored', async () => {
      const [one, two] = [await device(), await device()];
      const running = await rig();
      const older = running.storage.backend.clone();
      const firstId = await commissionVirtualDevice(controllerOf(running), one);
      await onlinePeer(controllerOf(running), firstId, 60_000);
      // Commissioned through the session flow, which records the allocator.
      const second = await running.commission(two.codes.qr);
      expect(second.state).toBe('succeeded');
      const used = [Number(firstId), Number(second.nodeId)];
      await running.storage.detach();
      // Several attaches after the snapshot was taken, then the snapshot comes back.
      let live = running.storage.backend;
      for (let attach = 0; attach < 3; attach += 1) {
        const owner = await StorageOwner.attach(running.port, { backend: live });
        await owner.detach();
        live = owner.backend;
      }
      const snapshotCounter = await groupCounter(older);

      await StorageOwner.attach(running.port, { backend: older });
      const three = await device();
      const third = await running.commission(three.codes.qr);

      expect(third.state).toBe('succeeded');
      expect(Number(third.nodeId)).toBeGreaterThan(Math.max(...used));
      expect(await groupCounter(older)).toBeGreaterThanOrEqual(snapshotCounter + COUNTER_MARGIN);
    });

    it('keeps the clock as the floor when a snapshot is months older than many attaches', async () => {
      const snapshot = new MemoryStorageBackend();
      await snapshot.commit([
        { type: 'set', context: ['controller', 'sessions'], values: { groupDataCounter: toJson(1) } },
      ]);
      const live = snapshot.clone();
      const taken = Date.UTC(2026, 5, 1);
      let highestNodeId = 0;
      let highestCounter = 0;
      // Fifty attaches over two months, far more than one margin covers.
      for (let attach = 0; attach < 50; attach += 1) {
        highestNodeId = await advanceCounters(live, new Date(taken + attach * 86_400_000));
        highestCounter = await groupCounter(live);
      }
      const restored = await advanceCounters(snapshot, new Date(taken + 61 * 86_400_000));
      expect(restored).toBeGreaterThan(highestNodeId);
      expect(await groupCounter(snapshot)).toBeGreaterThan(highestCounter);
    });
  });
});
