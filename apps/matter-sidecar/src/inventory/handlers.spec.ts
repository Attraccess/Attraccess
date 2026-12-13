// The freshness window of the administrators read: without it every detail page, command and lock event asked
// the device again. matter.js stays out: the peer helpers and the storage records are replaced.
import type { FabricManager } from '../fabric/manager';
import type { FeatureHandler } from '../request-pipeline';
import { readAdministrators } from '../nodes/peers';
import { ADMINISTRATORS_FRESH_MS, inventoryHandlers } from './handlers';

jest.mock('../nodes/peers', () => ({
  commissionedPeers: () => peers,
  findPeer: (_controller: unknown, nodeId: string) => peers.find((peer) => peer.id === nodeId),
  nodeIdOf: (peer: { id: string }) => peer.id,
  requireController: () => ({}),
  readAdministrators: jest.fn(),
}));
jest.mock('../storage/records', () => ({
  readAttestation: async () => attestation,
  readAttestations: async () => () => attestation,
}));

const attestation = { status: 'unknown', checkedAt: null };
const own = { fabricIndex: 1, vendorId: 0xfff1, fabricLabel: 'Attraccess', isOwn: true };
const other = { fabricIndex: 2, vendorId: 0x1234, fabricLabel: 'Home', isOwn: false };
type FakePeer = { id: string; lifecycle: { isOnline: boolean }; state: Record<string, unknown>; endpoints: [] };
const peer = (id: string, commissionedFabrics: number): FakePeer => ({
  id,
  lifecycle: { isOnline: true },
  state: { operationalCredentials: { commissionedFabrics }, commissioning: { fabricIndexOnPeer: 1 } },
  endpoints: [],
});
let peers: FakePeer[] = [];
const reads = readAdministrators as jest.MockedFunction<typeof readAdministrators>;

const manager = {
  controller: { running: true },
  backend: {},
  status: () => ({ state: 'initialized', fabricId: '42' }),
  onDetach: () => undefined,
  onFabricChange: () => undefined,
} as unknown as FabricManager;
const call = (handler: FeatureHandler | undefined, params: Record<string, string> = {}) =>
  (handler as FeatureHandler)({ params } as never) as Promise<{ administrators: unknown[]; nodes?: unknown[] }>;

describe('inventory administrators freshness', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    peers = [peer('7', 1)];
    reads.mockReset();
    reads.mockResolvedValue([own] as never);
  });
  afterEach(() => jest.useRealTimers());

  it('reads a device once within the window, and again after it', async () => {
    const handlers = inventoryHandlers(manager);
    await call(handlers['inventory.get'], { nodeId: '7' });
    await call(handlers['inventory.get'], { nodeId: '7' });
    expect(reads).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(ADMINISTRATORS_FRESH_MS);
    await call(handlers['inventory.get'], { nodeId: '7' });
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('never asks a device for a list, which has the administrators last read', async () => {
    peers = [peer('7', 1), peer('8', 1)];
    const handlers = inventoryHandlers(manager);
    await call(handlers['inventory.list']);
    expect(reads).not.toHaveBeenCalled();

    reads.mockResolvedValueOnce([own, other] as never);
    await call(handlers['inventory.get'], { nodeId: '7' });
    jest.advanceTimersByTime(ADMINISTRATORS_FRESH_MS);
    // No device answers any more: the list does not notice.
    reads.mockReturnValue(new Promise(() => undefined));
    const { nodes } = await call(handlers['inventory.list']);
    expect(nodes).toMatchObject([
      { nodeId: '7', reachable: true, administrators: [own, other], observedAt: expect.any(String) },
      { nodeId: '8', reachable: true, administrators: [], observedAt: null },
    ]);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('reads again at once when the device joined another fabric', async () => {
    const handlers = inventoryHandlers(manager);
    expect((await call(handlers['inventory.get'], { nodeId: '7' })).administrators).toEqual([own]);
    peers[0].state = { ...peers[0].state, operationalCredentials: { commissionedFabrics: 2 } };
    reads.mockResolvedValue([own, other] as never);
    expect((await call(handlers['inventory.get'], { nodeId: '7' })).administrators).toEqual([own, other]);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('shares one running read between requests', async () => {
    let finish: (value: never) => void = () => undefined;
    reads.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const handlers = inventoryHandlers(manager);
    const first = call(handlers['inventory.get'], { nodeId: '7' });
    const second = call(handlers['inventory.get'], { nodeId: '7' });
    await new Promise((resolve) => setImmediate(resolve));
    finish([own] as never);
    await Promise.all([first, second]);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('tries again on the next request after a failed read', async () => {
    reads.mockRejectedValueOnce(new Error('slow device'));
    const handlers = inventoryHandlers(manager);
    await call(handlers['inventory.get'], { nodeId: '7' });
    await call(handlers['inventory.get'], { nodeId: '7' });
    expect(reads).toHaveBeenCalledTimes(2);
  });
});
