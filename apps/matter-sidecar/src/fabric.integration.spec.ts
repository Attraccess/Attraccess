import { COMPATIBILITY_TABLE } from '@attraccess/matter-contract';
import { MatterController, type ControllerOptions } from './fabric/controller';
import { loadMatterPlatform, type FabricTuning, type MatterPlatform } from './matter-platform';
import { MemoryStorageBackend } from './storage/backend';
import { expectOk } from './testing/expect-ok';
import {
  http,
  REAL_CONTROLLER_DEADLINE_MS,
  startSidecar,
  validHeaders,
  type JsonBody,
  type Running,
} from './testing/harness';
import { storedSecrets } from './testing/secrets';
import { StorageOwner } from './testing/storage-owner';

// A test here runs up to two real controllers in a row, and under load each fabric create may take up to the request
// deadline. The budget leaves room for both, so a hung create fails in `expectOk` with its logs, not as a bare jest
// timeout.
jest.setTimeout(4 * REAL_CONTROLLER_DEADLINE_MS);

const post = (running: Running, path: string, body: unknown) =>
  http(running.port, 'POST', path, {
    headers: { ...validHeaders(), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const get = (running: Running, path: string) => http(running.port, 'GET', path, { headers: validHeaders() });
const create = (running: Running) => post(running, '/v1/fabric', { label: 'Attraccess' });

/** Controllers whose next verifications or fabric creations can be made to fail. */
function controllerHooks() {
  const hooks = { failVerifications: 0, failCreations: 0 };
  const createController = (options: ControllerOptions) => {
    const controller = new MatterController(options);
    if (hooks.failVerifications > 0) {
      hooks.failVerifications -= 1;
      controller.loadedFacts = async () => ({ fabricId: '1', rootCertFingerprint: '0'.repeat(64) });
    }
    if (hooks.failCreations > 0) {
      hooks.failCreations -= 1;
      const createFabric = controller.createFabric.bind(controller);
      controller.createFabric = async (label) => {
        await createFabric(label);
        throw new Error('creation failed late');
      };
    }
    return controller;
  };
  return { hooks, createController };
}

type FabricSidecar = Running & { changes: JsonBody[]; platform: () => MatterPlatform };

describe('the fabric on the attached storage (real matter.js controller)', () => {
  const running: Running[] = [];
  afterEach(async () => {
    for (const sidecar of running.splice(0)) await sidecar.stop();
  });

  /** Starts a sidecar with the real matter.js platform and records every `fabric.changed` it publishes. */
  const start = async (tuning: FabricTuning = {}): Promise<FabricSidecar> => {
    const changes: JsonBody[] = [];
    let platform: MatterPlatform | undefined;
    const sidecar = await startSidecar(
      { requestDeadlineMs: REAL_CONTROLLER_DEADLINE_MS },
      { loadPlatform: async (context) => (platform = await loadMatterPlatform(context, tuning)) },
    );
    running.push(sidecar);
    sidecar.sidecar.stream.subscribe((event) => {
      if (event.type === 'fabric.changed') changes.push(event.payload);
    });
    return { ...sidecar, changes, platform: () => platform as MatterPlatform };
  };

  it('starts without a fabric, creates none by itself and lists the families as available', async () => {
    const sidecar = await start();
    const storage = await StorageOwner.attach(sidecar.port);

    expect(storage.messages.at(-1)).toEqual({
      type: 'attached',
      fabric: { state: 'uninitialized', fabricId: null, rootCertFingerprint: null },
    });
    expect(expectOk(sidecar, await get(sidecar, '/v1/fabric'))).toMatchObject({ state: 'uninitialized' });
    expect(sidecar.platform().fabric?.controller).toBeUndefined();
    expect([...storage.backend.entries.keys()].filter((context) => context.startsWith('controller'))).toEqual([]);
    const families = (await get(sidecar, '/v1/capabilities')).body.capabilities;
    const available = families.filter((entry: JsonBody) => entry.available).map((entry: JsonBody) => entry.family);
    expect(available).toEqual(expect.arrayContaining(['fabric', 'inventory', 'commissioning', 'commands']));
    expect(sidecar.changes).toEqual([{ state: 'uninitialized', fabricId: null }]);
  });

  it('creates one fabric, refuses a second one and keeps it across a sidecar restart', async () => {
    const first = await start();
    const storage = await StorageOwner.attach(first.port);
    const created = expectOk(first, await create(first));
    expect(created).toEqual({
      state: 'initialized',
      fabricId: expect.stringMatching(/^[0-9]+$/),
      rootCertFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(first.changes.slice(1)).toEqual([{ state: 'initialized', fabricId: created.fabricId }]);
    const second = await create(first);
    expect([second.status, second.body.error.code]).toEqual([409, 'fabric_exists']);
    await first.stop();
    // The sidecar paused Matter and told the plugin before it went.
    await storage.until(() => storage.closed);
    expect(storage.messages.at(-1)).toEqual({ type: 'detached' });

    const restarted = await start();
    await StorageOwner.attach(restarted.port, { backend: storage.backend });

    expect(expectOk(restarted, await get(restarted, '/v1/fabric'))).toEqual(created);
    expect(restarted.platform().fabric?.controller?.running).toBe(true);
    expect((await create(restarted)).body.error.code).toBe('fabric_exists');
  });

  it('never puts fabric key material in a log line, an event or a response', async () => {
    const sidecar = await start();
    const events: unknown[] = [];
    sidecar.sidecar.stream.subscribe((event) => events.push(event));
    const storage = await StorageOwner.attach(sidecar.port);
    const answers = [await create(sidecar), await create(sidecar)];
    await storage.detach();
    await StorageOwner.attach(sidecar.port, { backend: storage.backend });
    for (const path of ['/v1/fabric', '/v1/nodes', '/v1/state', '/v1/subscriptions', '/health/ready', '/version']) {
      answers.push(await get(sidecar, path));
    }

    const secrets = storedSecrets(storage.backend);
    // The root CA key, the operational key and the IPK, each in three encodings at least.
    expect(secrets.length).toBeGreaterThanOrEqual(9);
    const everything = JSON.stringify([sidecar.logs, events, sidecar.changes, answers.map((answer) => answer.raw)]);
    for (const secret of secrets) expect(everything).not.toContain(secret);
  });

  it('drops what a failed creation wrote, so the storage stays without a fabric', async () => {
    const { hooks, createController } = controllerHooks();
    const sidecar = await start({ createController });
    const storage = await StorageOwner.attach(sidecar.port);
    hooks.failCreations = 1;

    const failed = await create(sidecar);

    expect([failed.status, failed.body.error.code]).toEqual([500, 'internal_error']);
    expect([...storage.backend.entries.keys()].filter((context) => context.startsWith('controller'))).toEqual([]);
    expect((await get(sidecar, '/v1/fabric')).body.state).toBe('uninitialized');
    expect(expectOk(sidecar, await create(sidecar)).state).toBe('initialized');
  });

  it('refuses an attach whose fabric does not verify, and takes the storage again once it does', async () => {
    const { hooks, createController } = controllerHooks();
    const sidecar = await start({ createController });
    const storage = await StorageOwner.attach(sidecar.port);
    const created = expectOk(sidecar, await create(sidecar));
    await storage.detach();
    hooks.failVerifications = 1;

    await expect(StorageOwner.attach(sidecar.port, { backend: storage.backend })).rejects.toThrow('internal_error');
    expect((await get(sidecar, '/v1/fabric')).body.error.code).toBe('storage_unavailable');
    expect(sidecar.platform().fabric?.controller).toBeUndefined();

    await StorageOwner.attach(sidecar.port, { backend: storage.backend });
    expect(expectOk(sidecar, await get(sidecar, '/v1/fabric'))).toEqual(created);
  });

  it('serves the stored fabric only: another storage is another (or no) fabric', async () => {
    const sidecar = await start();
    const own = await StorageOwner.attach(sidecar.port);
    const created = expectOk(sidecar, await create(sidecar));
    await own.detach();

    const other = await StorageOwner.attach(sidecar.port, { backend: new MemoryStorageBackend() });
    expect((await get(sidecar, '/v1/fabric')).body.state).toBe('uninitialized');
    const replaced = expectOk(sidecar, await create(sidecar));
    expect(replaced.rootCertFingerprint).not.toBe(created.rootCertFingerprint);
    await other.detach();

    await StorageOwner.attach(sidecar.port, { backend: own.backend });
    expect(expectOk(sidecar, await get(sidecar, '/v1/fabric'))).toEqual(created);
  });

  it('runs one fabric-mutating operation at a time', async () => {
    const sidecar = await start();
    await StorageOwner.attach(sidecar.port);
    let release: () => void = () => undefined;
    const held = sidecar.platform().fabric?.runExclusive(() => new Promise<void>((resolve) => (release = resolve)));
    try {
      expect((await create(sidecar)).body.error.code).toBe('busy');
    } finally {
      release();
      await held;
    }
    expect(expectOk(sidecar, await create(sidecar)).state).toBe('initialized');
  });

  it('reports the sidecar release and the pinned matter.js', async () => {
    const sidecar = await start();
    expect((await get(sidecar, '/version')).body).toMatchObject({
      sidecar: COMPATIBILITY_TABLE[0].sidecar,
      matterJs: COMPATIBILITY_TABLE[0].matterJs,
    });
  });
});
