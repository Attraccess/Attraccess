// Removal from the fabric: normal (RemoveFabric for the Attraccess fabric only), unreachable device, and force removal
// with the device stopped and with the device running (proof that force never contacts it). The device leaves the list;
// its history stays readable from the audit log by node number. Needs mDNS over loopback.
import { commissionVirtualDevice, openSharingWindow } from '../../../matter-sidecar/src/testing/virtual-device';
import {
  ADMIN_ONLY,
  auditActions,
  Cleanup,
  commissioned,
  COMMISSIONER,
  everythingStored,
  expectNoSecrets,
  history,
  loopbackMdns,
  nodeList,
  OPERATOR,
  reachable,
  TEST_PAA,
  type Json,
  type Stack,
} from './commissioning.test-utils';

const remove = (stack: Stack, nodeId: string, mode: 'normal' | 'force', headers = COMMISSIONER) =>
  stack.api().post(`/api/matter/nodes/${nodeId}/remove`).set(headers).send({ mode, confirm: true });
/** Node IDs the sidecar's controller lists now, read from the sidecar itself. */
const sidecarNodeIds = async (stack: Stack): Promise<string[]> => {
  const listed = await stack.rig.call('GET', '/v1/nodes');
  expect(listed.status).toBe(200);
  return (listed.body.nodes as { nodeId: string }[]).map((node) => node.nodeId);
};
const historyActions = async (stack: Stack, nodeId: string): Promise<string[]> =>
  (await history(stack, nodeId, '?limit=100')).items.map((item: Json) => item.action);
const detailStatus = async (stack: Stack, nodeId: string) =>
  (await stack.api().get(`/api/matter/nodes/${nodeId}`).set(OPERATOR)).status;

describe('removal from the fabric', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  beforeAll(() => mdns.start());
  afterAll(() => mdns.stop());
  afterEach(() => cleanup.all());

  it('removes only the Attraccess fabric; the device leaves the list and its history stays; it can be added again', async () => {
    const light = await cleanup.device();
    const other = await cleanup.second();
    const otherNodeId = await commissionVirtualDevice(other.controller, light);
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const sharing = await openSharingWindow(other.controller, otherNodeId);
    const { nodeId } = await commissioned(stack, sharing.manual);
    await reachable(stack, nodeId);
    expect(light.fabricIds()).toHaveLength(2);

    const removed = await remove(stack, nodeId, 'normal').expect(200);

    expect(removed.body).toEqual({ nodeId, result: 'removed_from_fabric' });
    // The other ecosystem keeps its fabric; the device was not factory-reset.
    expect(light.fabricIds()).toEqual([other.fabricId]);
    expect(await nodeList(stack)).toEqual([]);
    expect(await detailStatus(stack, nodeId)).toBe(404);
    expect(auditActions(stack)).toEqual(
      expect.arrayContaining(['matter.node_commissioned', 'matter.node_removed_from_fabric']),
    );
    expect(await historyActions(stack, nodeId)).toEqual(
      expect.arrayContaining(['matter.node_removed_from_fabric', 'matter.node_commissioned']),
    );
    const entry = (await history(stack, nodeId)).items.find(
      (item: Json) => item.action === 'matter.node_removed_from_fabric',
    );
    expect(entry.details).toMatchObject({ nodeId, fabricId: stack.fabricId, uniqueId: 'virtual-1' });
    // A second removal has nothing left to remove.
    await remove(stack, nodeId, 'normal').expect(404);

    // Adding it again gives a new node number; the removed one's history stays its own.
    const reopened = await openSharingWindow(other.controller, otherNodeId);
    const again = await commissioned(stack, reopened.qr);
    expect(again.nodeId).not.toBe(nodeId);
    expect((await nodeList(stack)).map((node) => node.nodeId)).toEqual([again.nodeId]);
    expect(await historyActions(stack, again.nodeId)).not.toContain('matter.node_removed_from_fabric');
    expect(await historyActions(stack, nodeId)).toContain('matter.node_removed_from_fabric');
    expect(stack.host.auditLog.rejected).toEqual([]);
    expectNoSecrets(await everythingStored(stack), light, [sharing.manual, sharing.qr, reopened.manual, reopened.qr]);

    // The history is the audit log's: also readable after both sides restarted.
    await stack.stopSidecar();
    await stack.startSidecar();
    await stack.restartPlugin();
    expect(await historyActions(stack, nodeId)).toContain('matter.node_removed_from_fabric');
    expect((await nodeList(stack)).map((node) => node.nodeId)).toEqual([again.nodeId]);
  }, 300_000);

  it('refuses to remove an unreachable device normally, changes nothing, then force-removes it without contacting it', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const { nodeId } = await commissioned(stack, light.codes.qr);
    await reachable(stack, nodeId);
    await light.stop();

    const refused = await remove(stack, nodeId, 'normal');

    expect(refused.status).toBe(409);
    expect(['device_unreachable', 'timeout']).toContain(refused.body.code);
    expect(await sidecarNodeIds(stack)).toContain(nodeId);
    expect((await nodeList(stack)).map((node) => node.nodeId)).toEqual([nodeId]);
    expect(auditActions(stack)).toContain('matter.node_removal_failed');
    expect(auditActions(stack)).not.toContain('matter.node_removed_from_fabric');

    const forced = await remove(stack, nodeId, 'force').expect(200);

    expect(forced.body).toEqual({ nodeId, result: 'forgotten' });
    expect(await sidecarNodeIds(stack)).not.toContain(nodeId);
    expect(await nodeList(stack)).toEqual([]);
    expect(await historyActions(stack, nodeId)).toEqual(
      expect.arrayContaining([
        'matter.node_force_removed_from_fabric',
        'matter.node_removal_failed',
        'matter.node_commissioned',
      ]),
    );
    expect(stack.host.auditLog.rejected).toEqual([]);
  }, 300_000);

  it('force-removes a running device without contacting it: the device still lists the Attraccess fabric', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const { nodeId } = await commissioned(stack, light.codes.qr);
    await reachable(stack, nodeId);
    expect(light.fabricIds()).toEqual([stack.fabricId]);

    await remove(stack, nodeId, 'force').expect(200);

    expect(await sidecarNodeIds(stack)).not.toContain(nodeId);
    expect(auditActions(stack)).toContain('matter.node_force_removed_from_fabric');
    expect(auditActions(stack)).not.toContain('matter.node_removed_from_fabric');
    // Read from the running device now: no RemoveFabric reached it, so it still holds the Attraccess credentials.
    expect(light.fabricIds()).toEqual([stack.fabricId]);
    // The forgotten node stays forgotten across a restart of the sidecar.
    await stack.stopSidecar();
    await stack.startSidecar();
    expect(await nodeList(stack)).toEqual([]);
    expect(light.fabricIds()).toEqual([stack.fabricId]);
  }, 300_000);

  it('requires the explicit confirmation and the commission permission', async () => {
    const light = await cleanup.device();
    const stack = await cleanup.stack({ tuning: TEST_PAA });
    const { nodeId } = await commissioned(stack, light.codes.manual11);
    const url = `/api/matter/nodes/${nodeId}/remove`;
    expect((await stack.api().post(url).set(COMMISSIONER).send({ mode: 'normal' })).status).toBe(400);
    expect((await stack.api().post(url).set(COMMISSIONER).send({ mode: 'normal', confirm: false })).status).toBe(400);
    expect((await remove(stack, nodeId, 'normal', ADMIN_ONLY)).status).toBe(403);
    expect(light.fabricIds()).toContain(stack.fabricId);
  }, 180_000);
});
