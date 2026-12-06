// The sidecar keeps nothing on disk: the plugin attaches its database over the storage channel. Covers attaching and
// readiness, creating the fabric, that nothing secret leaves the encrypted rows, pausing and resuming across a plugin
// restart, one owner at a time, and a sidecar restart on the same database (which is what replaces backup and restore),
// including an older copy of that database. Needs mDNS over loopback.
import { matterStorage, type MatterStorageRow } from '../backend/plugin-storage/access';
import {
  ADMIN_ONLY,
  attached,
  Cleanup,
  commissioned,
  connect,
  everythingStored,
  expectNoSecrets,
  loopbackMdns,
  nodeDetail,
  nodeList,
  reachable,
  storageState,
  TEST_PAA,
  until,
  type Json,
  type Stack,
} from './commissioning.test-utils';
import { bootHost, type Host } from './host.test-utils';
import { freeTcpPort, startRig } from './sidecar.test-utils';

const rowsOf = (host: Host) => matterStorage(host.context).tables.matterStorage.find();
const fabricStatus = async (stack: Stack): Promise<Json> =>
  (await stack.api().get('/api/matter/fabric').set(ADMIN_ONLY).expect(200)).body;

/** Replaces the whole sidecar storage of the plugin, as restoring a database dump does. */
async function restoreRows(host: Host, rows: MatterStorageRow[]): Promise<void> {
  const { matterStorage: table } = matterStorage(host.context).tables;
  await table.delete({});
  await table.insertMany(rows);
}

/** The binary values matter.js stored (keys, certificates), decrypted: what must not appear anywhere in clear. */
function binarySecrets(host: Host, rows: MatterStorageRow[]): string[] {
  const found: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      // matter.js writes binary data as tagged JSON inside a string.
      if (value.startsWith('{"__object__":"Uint8Array"')) {
        const { __value__ } = JSON.parse(value) as { __value__: string };
        if (__value__.length >= 32) found.push(__value__);
        return;
      }
      if (value.startsWith('{') || value.startsWith('[')) {
        try {
          walk(JSON.parse(value));
        } catch {
          // Not JSON.
        }
      }
      return;
    }
    if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  for (const row of rows) walk(host.context.secrets.decrypt(row.value));
  return found;
}

describe('the plugin as the sidecar storage', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  it('attaches, makes the sidecar ready and creates the fabric into encrypted rows that leak nothing', async () => {
    const port = await freeTcpPort();
    const rig = await startRig(port);
    const host = await bootHost();
    cleanup.add(() => rig.stop());
    cleanup.add(() => host.close());
    expect((await rig.call('GET', '/health/ready')).status).toBe(503);

    await connect(host, port);
    await attached(host);

    expect((await rig.call('GET', '/health/ready')).body).toMatchObject({ status: 'ready', checks: { storage: true } });
  }, 60_000);

  it('creates the fabric once; its key material is only ever stored encrypted', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const status = await fabricStatus(stack);
    expect(status).toEqual({
      connected: true,
      storage: 'attached',
      fabric: { state: 'initialized', fabricId: stack.fabricId, rootCertFingerprint: expect.any(String) },
      canCreateFabric: false,
    });
    const again = await stack.api().post('/api/matter/fabric/create').set(ADMIN_ONLY).send({}).expect(409);
    expect(again.body.code).toBe('fabric_exists');
    await commissioned(stack, light.codes.qr);

    const rows = await rowsOf(stack.host);
    expect(rows.length).toBeGreaterThan(5);
    const secrets = binarySecrets(stack.host, rows);
    // The root key pair, the operational key and the certificates are all binary values.
    expect(secrets.length).toBeGreaterThan(3);
    const everything = await everythingStored(stack);
    for (const secret of secrets) expect(everything).not.toContain(secret);
    expect(everything).not.toMatch(/__object__|privateKey|BEGIN [A-Z ]*PRIVATE KEY/);
    for (const row of rows) {
      // Ciphertext of the host, never the JSON matter.js wrote.
      expect(row.value).not.toBe(stack.host.context.secrets.decrypt(row.value));
      expect(row.value).not.toMatch(/^[[{"]/);
    }
    expectNoSecrets(everything, light);
    expect(stack.host.auditLog.rejected).toEqual([]);
  }, 180_000);

  it('pauses Matter while the plugin is stopped and resumes the same fabric and device when it is back', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const { nodeId } = await commissioned(stack, light.codes.qr);
    await reachable(stack, nodeId);

    await stack.stopPlugin();

    await until(async () => (await stack.rig.call('GET', '/health/ready')).status === 503, 15_000, 'Matter to pause');
    // The plugin detached before it closed: the controller stopped while its storage still took the last writes.
    expect(stack.rig.logs.join('')).toContain('matter storage detached');
    expect(stack.rig.logs.join('')).not.toContain('did not stop cleanly');
    expect((await stack.rig.call('GET', '/v1/fabric')).body.error.code).toBe('storage_unavailable');
    expect((await stack.rig.call('GET', '/v1/nodes')).body.error.code).toBe('storage_unavailable');

    await stack.startPlugin();

    expect((await fabricStatus(stack)).fabric).toMatchObject({ state: 'initialized', fabricId: stack.fabricId });
    expect((await nodeList(stack)).map((node) => node.nodeId)).toEqual([nodeId]);
    await reachable(stack, nodeId);
    expect(light.fabricIds()).toEqual([stack.fabricId]);
  }, 240_000);

  it('refuses a second Attraccess instance and lets it take over once the first has closed', async () => {
    const stack = await cleanup.stack();
    const other = await bootHost();
    cleanup.add(() => other.close());

    await connect(other, stack.port);
    await until(() => storageState(other) === 'owned_elsewhere', 30_000, 'the refusal');
    const refused = (await stack.api().get('/api/matter/fabric').set(ADMIN_ONLY).expect(200)).body;
    expect(refused.storage).toBe('attached');
    expect(await rowsOf(other)).toEqual([]);

    await stack.stopPlugin();

    await until(() => storageState(other) === 'attached', 90_000, 'the takeover');
    // The second installation's database holds no fabric: the sidecar kept nothing of the first one's.
    const status = (await stack.rig.call('GET', '/v1/fabric')).body;
    expect(status).toMatchObject({ state: 'uninitialized', fabricId: null });
  }, 150_000);

  it('restores fabric and devices on a restarted sidecar; an older database copy never reuses a node ID', async () => {
    const first = await cleanup.device();
    const second = await cleanup.device();
    const third = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const one = await commissioned(stack, first.codes.qr);
    await reachable(stack, one.nodeId);
    const olderCopy = await rowsOf(stack.host);
    const two = await commissioned(stack, second.codes.qr);

    await stack.stopSidecar();
    await until(() => stack.host.service.connection.status().state !== 'connected', 30_000, 'the lost connection');
    expect((await stack.api().get('/api/matter/nodes').set(ADMIN_ONLY)).status).toBe(503);
    await stack.startSidecar();

    expect((await fabricStatus(stack)).fabric.fabricId).toBe(stack.fabricId);
    expect((await nodeList(stack)).map((node) => node.nodeId).sort()).toEqual([one.nodeId, two.nodeId].sort());
    await reachable(stack, one.nodeId);
    expect((await nodeDetail(stack, two.nodeId)).identity.uniqueId).toBe('virtual-1');

    // The dump taken before the second commissioning is restored while Attraccess is down.
    await stack.stopPlugin();
    await restoreRows(stack.host, olderCopy);
    await stack.startPlugin();

    expect((await fabricStatus(stack)).fabric.fabricId).toBe(stack.fabricId);
    expect((await nodeList(stack)).map((node) => node.nodeId)).toEqual([one.nodeId]);
    await reachable(stack, one.nodeId);
    const three = await commissioned(stack, third.codes.qr);
    expect([one.nodeId, two.nodeId]).not.toContain(three.nodeId);
    expect(BigInt(three.nodeId)).toBeGreaterThan(BigInt(two.nodeId));
  }, 400_000);
});
