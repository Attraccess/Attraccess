import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BridgedDeviceBasicInformationServer } from '@matter/main/behaviors';
import { Endpoint } from '@matter/main';
import { OnOffLightDevice } from '@matter/main/devices';
import { AggregatorEndpoint } from '@matter/main/endpoints';
import { Status, StatusResponseError } from '@matter/main/types';
import { loadMatterPlatform, type MatterPlatform } from './matter-platform';
import { expectOk } from './testing/expect-ok';
import {
  http,
  REAL_CONTROLLER_DEADLINE_MS,
  startSidecar,
  validHeaders,
  type JsonBody,
  type Running,
} from './testing/harness';
import { freeUdpPort } from './testing/ports';
import { StorageOwner } from './testing/storage-owner';
import { startSecondController, type SecondController } from './testing/second-controller';
import {
  commissionVirtualDevice,
  startVirtualDevice,
  useLoopbackMdns,
  type VirtualDevice,
} from './testing/virtual-device';

/** DELETE carries a body here, and Node frames one only when `content-length` says so. */
const call = (running: Running, method: string, path: string, body?: unknown) => {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return http(running.port, method, path, {
    headers: {
      ...validHeaders(),
      'content-type': 'application/json',
      ...(payload === undefined ? {} : { 'content-length': String(Buffer.byteLength(payload)) }),
    },
    body: payload,
  });
};

// The device, the sidecar's controller and a second controller ("another ecosystem") run in this process and find each
// other over mDNS on the loopback interface.
describe('inventory, removal and sharing (real matter.js controller and virtual device)', () => {
  let restoreMdns: () => void;
  beforeAll(() => {
    restoreMdns = useLoopbackMdns();
  });
  afterAll(() => restoreMdns());

  const directories: string[] = [];
  const stoppers: (() => Promise<unknown>)[] = [];
  const tmp = () => {
    const directory = mkdtempSync(join(tmpdir(), 'matter-nodes-'));
    directories.push(directory);
    return directory;
  };
  afterEach(async () => {
    for (const stop of stoppers.splice(0).reverse()) await stop().catch(() => undefined);
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** A sidecar with a fabric and one commissioned virtual light. */
  async function setup(prepare: (device: VirtualDevice) => Promise<unknown> = async () => undefined) {
    const changes: JsonBody[] = [];
    let platform: MatterPlatform | undefined;
    const sidecar = await startSidecar(
      { requestDeadlineMs: REAL_CONTROLLER_DEADLINE_MS },
      {
        loadPlatform: async (context) =>
          (platform = await loadMatterPlatform({
            ...context,
            onFabricChanged: (payload) => {
              changes.push(payload);
              context.onFabricChanged(payload);
            },
          })),
      },
    );
    stoppers.push(() => sidecar.stop());
    const storage = await StorageOwner.attach(sidecar.port);
    const device: VirtualDevice = await startVirtualDevice(tmp(), await freeUdpPort());
    stoppers.push(() => device.stop());
    await prepare(device);
    const fabric = expectOk(sidecar, await call(sidecar, 'POST', '/v1/fabric', { label: 'Attraccess' }));
    expect(fabric.state).toBe('initialized');
    const controller = platform?.fabric?.controller;
    if (!controller) throw new Error('the controller is not running');
    const nodeId = await commissionVirtualDevice(controller, device);
    return { sidecar, storage, device, fabric, nodeId, changes, platform: platform as MatterPlatform };
  }
  /** Writes need the live subscription, which comes up shortly after the commissioning. */
  async function connected(sidecar: Running, nodeId: string) {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const state = await call(sidecar, 'GET', `/v1/nodes/${nodeId}/state`);
      if (state.body.health?.subscriptionActive) return;
      if (Date.now() > deadline) throw new Error(`node ${nodeId} did not connect: ${state.raw}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const other = async (): Promise<SecondController> => {
    const controller = await startSecondController();
    stoppers.push(() => controller.stop());
    return controller;
  };

  it('reports an empty inventory without a fabric and lists both new families as available', async () => {
    const sidecar = await startSidecar({}, { loadPlatform: (context) => loadMatterPlatform(context) });
    stoppers.push(() => sidecar.stop());
    await StorageOwner.attach(sidecar.port);
    expect((await call(sidecar, 'GET', '/v1/nodes')).body).toEqual({ fabricId: null, nodes: [] });
    const families = (await call(sidecar, 'GET', '/v1/capabilities')).body.capabilities;
    const available = (family: string) => families.find((entry: JsonBody) => entry.family === family).available;
    expect(available('inventory')).toBe(true);
    expect(available('commissioning')).toBe(true);
  });

  it('lists a commissioned node with identity, endpoints, clusters and its own administrator entry', async () => {
    const { sidecar, fabric, nodeId, device } = await setup();
    const list = (await call(sidecar, 'GET', '/v1/nodes')).body;
    expect(list).toMatchObject({ fabricId: fabric.fabricId });
    expect(list.nodes).toHaveLength(1);
    const node = (await call(sidecar, 'GET', `/v1/nodes/${nodeId}`)).body;
    expect(node).toMatchObject({
      nodeId,
      reachable: true,
      vendorId: 0xfff1,
      productId: 0x8000,
      vendorName: 'Attraccess tests',
      productName: 'Virtual light',
      serialNumber: 'virtual-1',
      softwareVersion: 1,
      attestation: { status: 'unknown', checkedAt: null },
    });
    expect(node.observedAt).toEqual(expect.any(String));
    const root = node.endpoints.find((endpoint: JsonBody) => endpoint.endpointId === 0);
    const light = node.endpoints.find((endpoint: JsonBody) => endpoint.endpointId === 1);
    expect(root.parentEndpointId).toBeNull();
    expect(light).toMatchObject({
      parentEndpointId: 0,
      bridged: null,
      deviceTypes: [{ deviceTypeId: 256, revision: 4 }],
    });
    const onOff = light.clusters.find((cluster: JsonBody) => cluster.clusterId === 6);
    expect(onOff).toMatchObject({ role: 'server', revision: 6, featureMap: 1 });
    expect(onOff.attributeIds).toContain(0);
    expect(onOff.acceptedCommandIds).toEqual(expect.arrayContaining([0, 1, 2]));
    expect(node.administrators).toEqual([{ fabricIndex: 1, vendorId: 0xfff1, fabricLabel: 'Attraccess', isOwn: true }]);
    expect(device.fabricIds()).toContain(fabric.fabricId);
    expect((await call(sidecar, 'GET', '/v1/nodes/9999')).status).toBe(404);
  }, 120_000);

  it('shares a node: the second controller joins with the code, the device lists both fabrics, the code is never logged', async () => {
    const { sidecar, device, fabric, nodeId, changes } = await setup();
    const second = await other();
    const before = changes.length;
    const opened = await call(sidecar, 'POST', `/v1/nodes/${nodeId}/commissioning-window`, { timeoutSec: 180 });
    expect(opened.status).toBe(200);
    expect(opened.body.manualCode).toMatch(/^[0-9]{11}$/);
    expect(opened.body.qrCode).toMatch(/^MT:/);
    expect(new Date(opened.body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 170_000);
    await second.commissionWithCode(opened.body.manualCode);
    expect(device.fabricIds().sort()).toEqual([fabric.fabricId, second.fabricId].sort());
    const node = (await call(sidecar, 'GET', `/v1/nodes/${nodeId}`)).body;
    expect(node.administrators).toHaveLength(2);
    expect(node.administrators.filter((entry: JsonBody) => entry.isOwn)).toHaveLength(1);
    // Sharing does not change Attraccess's own fabric.
    expect(changes).toHaveLength(before);
    const logs = (sidecar as Running).logs.join('\n');
    for (const secret of [opened.body.manualCode, opened.body.qrCode]) expect(logs).not.toContain(secret);
    expect(JSON.stringify(sidecar.sidecar.stream)).not.toContain(opened.body.manualCode);
  }, 120_000);

  it('writes the NodeLabel to the device itself and lists it', async () => {
    const { sidecar, device, nodeId } = await setup();
    await connected(sidecar, nodeId);

    const written = await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { label: 'Workshop light' });

    expect([written.status, written.body]).toEqual([200, { nodeId, endpointId: 0, label: 'Workshop light' }]);
    expect(device.node.state.basicInformation.nodeLabel).toBe('Workshop light');
    // Read at once, with no waiting: the answer of the write means the list shows the new name.
    const node = expectOk(sidecar, await call(sidecar, 'GET', `/v1/nodes/${nodeId}`));
    expect(node).toMatchObject({ nodeLabel: 'Workshop light', labelWritable: true, uniqueId: 'virtual-1' });
    expect(node.endpoints[0]).toMatchObject({ endpointId: 0, label: 'Workshop light', labelWritable: true });
    expect(node.endpoints[1]).toMatchObject({ endpointId: 1, label: null, labelWritable: false, labels: [] });

    const refused = await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { endpointId: 1, label: 'x' });
    expect([refused.status, refused.body.error.code]).toEqual([409, 'label_not_writable']);
    expect((await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { endpointId: 9, label: 'x' })).status).toBe(404);
    expect((await call(sidecar, 'PUT', '/v1/nodes/9999/label', { label: 'x' })).status).toBe(404);
    expect((await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { label: 'x'.repeat(33) })).status).toBe(400);
    // Matter counts bytes: 17 umlauts are 34 bytes, too long although they are 17 characters.
    expect((await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { label: 'ü'.repeat(17) })).status).toBe(400);
    expect(device.node.state.basicInformation.nodeLabel).toBe('Workshop light');
  }, 120_000);

  it('writes the NodeLabel of a bridged endpoint to that endpoint only', async () => {
    const lamp = new Endpoint(OnOffLightDevice.with(BridgedDeviceBasicInformationServer), {
      id: 'lamp',
      bridgedDeviceBasicInformation: { reachable: true, nodeLabel: 'Lamp', uniqueId: 'lamp-1' },
    });
    const { sidecar, device, nodeId } = await setup(async (bridge) => {
      const aggregator = new Endpoint(AggregatorEndpoint, { id: 'aggregator' });
      await bridge.node.add(aggregator);
      await aggregator.add(lamp);
    });
    await connected(sidecar, nodeId);
    const node = expectOk(sidecar, await call(sidecar, 'GET', `/v1/nodes/${nodeId}`));
    const endpoint = node.endpoints.find((entry: JsonBody) => entry.bridged);
    expect(endpoint).toMatchObject({ label: 'Lamp', labelWritable: true, bridged: { uniqueId: 'lamp-1' } });

    const written = await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, {
      endpointId: endpoint.endpointId,
      label: 'Bench lamp',
    });

    expect(written.status).toBe(200);
    expect(lamp.state.bridgedDeviceBasicInformation.nodeLabel).toBe('Bench lamp');
    expect(device.node.state.basicInformation.nodeLabel).toBe('Virtual light');
  }, 120_000);

  it('reports a name the device refuses as label_rejected, not as an unreachable device', async () => {
    // A bridged device that answers some names with CONSTRAINT_ERROR, as real devices do for a name that is too long.
    class PickyBridgedInformation extends BridgedDeviceBasicInformationServer {
      override async initialize() {
        await super.initialize();
        this.maybeReactTo(this.events.nodeLabel$Changing, (label: string) => {
          if (label.startsWith('Refused')) throw new StatusResponseError('Name refused', Status.ConstraintError);
        });
      }
    }
    const lamp = new Endpoint(OnOffLightDevice.with(PickyBridgedInformation), {
      id: 'lamp',
      bridgedDeviceBasicInformation: { reachable: true, nodeLabel: 'Lamp', uniqueId: 'lamp-1' },
    });
    const { sidecar, nodeId } = await setup(async (bridge) => {
      const aggregator = new Endpoint(AggregatorEndpoint, { id: 'aggregator' });
      await bridge.node.add(aggregator);
      await aggregator.add(lamp);
    });
    await connected(sidecar, nodeId);
    const endpointId = lamp.number;

    const refused = await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { endpointId, label: 'Refused name' });

    expect([refused.status, refused.body.error.code, refused.body.error.retryable]).toEqual([
      409,
      'label_rejected',
      false,
    ]);
    expect(lamp.state.bridgedDeviceBasicInformation.nodeLabel).toBe('Lamp');
    // A name the device takes still goes through on the same connection.
    expect((await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { endpointId, label: 'Bench lamp' })).status).toBe(
      200,
    );
    expect(lamp.state.bridgedDeviceBasicInformation.nodeLabel).toBe('Bench lamp');
  }, 120_000);

  it('never reports a label write to a vanished device as done', async () => {
    const { sidecar, device, nodeId } = await setup();
    await connected(sidecar, nodeId);
    await device.stop();

    const refused = await call(sidecar, 'PUT', `/v1/nodes/${nodeId}/label`, { label: 'Never' });

    // Refused at once when the loss is already known, otherwise the write is not confirmed in time.
    expect([
      [409, 'device_unreachable'],
      [504, 'timeout'],
    ]).toContainEqual([refused.status, refused.body.error.code]);
  }, 120_000);

  it('closes a sharing window, and says so when none is open', async () => {
    const { sidecar, nodeId } = await setup();
    await call(sidecar, 'POST', `/v1/nodes/${nodeId}/commissioning-window`, {});
    expect((await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}/commissioning-window`, {})).body).toEqual({
      nodeId,
      closed: true,
    });
    expect((await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}/commissioning-window`, {})).body).toEqual({
      nodeId,
      closed: false,
    });
    expect((await call(sidecar, 'POST', `/v1/nodes/${nodeId}/commissioning-window`, { timeoutSec: 60 })).status).toBe(
      400,
    );
  }, 120_000);

  it('removes a node normally: RemoveFabric for our fabric only, fabric.changed published', async () => {
    const { sidecar, device, fabric, nodeId, changes } = await setup();
    const second = await other();
    const opened = await call(sidecar, 'POST', `/v1/nodes/${nodeId}/commissioning-window`, {});
    await second.commissionWithCode(opened.body.manualCode);
    const before = changes.length;

    const removed = await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}`, { force: false });
    expect(removed.body).toEqual({ nodeId, result: 'removed_from_fabric' });
    expect(device.fabricIds()).toEqual([second.fabricId]);
    expect(device.fabricIds()).not.toContain(fabric.fabricId);
    expect((await call(sidecar, 'GET', '/v1/nodes')).body.nodes).toEqual([]);
    expect((await call(sidecar, 'GET', `/v1/nodes/${nodeId}`)).status).toBe(404);
    expect(changes.slice(before)).toEqual([{ fabricId: fabric.fabricId, state: 'initialized' }]);
  }, 120_000);

  it('refuses a normal removal of an unreachable device and changes nothing; a forced removal works', async () => {
    const { sidecar, device, fabric, nodeId, changes } = await setup();
    const before = changes.length;
    await device.stop();

    const refused = await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}`, { force: false });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('device_unreachable');
    expect((await call(sidecar, 'GET', '/v1/nodes')).body.nodes).toHaveLength(1);
    expect(changes).toHaveLength(before);

    const forced = await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}`, { force: true });
    expect(forced.body).toEqual({ nodeId, result: 'forgotten' });
    expect((await call(sidecar, 'GET', '/v1/nodes')).body.nodes).toEqual([]);
    expect(changes.slice(before)).toEqual([{ fabricId: fabric.fabricId, state: 'initialized' }]);
    expect((await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}`, { force: true })).status).toBe(404);
  }, 180_000);

  it('runs removal and sharing through the single-flight gate: removal and sharing get busy meanwhile', async () => {
    const { sidecar, nodeId, platform } = await setup();
    let release: () => void = () => undefined;
    const held = platform.fabric?.runExclusive(() => new Promise<void>((resolve) => (release = resolve)));
    try {
      expect((await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}`, { force: true })).body.error.code).toBe('busy');
      expect((await call(sidecar, 'POST', `/v1/nodes/${nodeId}/commissioning-window`, {})).body.error.code).toBe(
        'busy',
      );
      expect((await call(sidecar, 'DELETE', `/v1/nodes/${nodeId}/commissioning-window`, {})).body.error.code).toBe(
        'busy',
      );
    } finally {
      release();
      await held;
    }
    expect((await call(sidecar, 'GET', '/v1/nodes')).body.nodes).toHaveLength(1);
  }, 120_000);
});
