import type { OperationResponse } from '@attraccess/matter-contract';
import type { ClientNode } from '@matter/main';
import { ApiError } from '../api-error';
import type { FabricManager } from '../fabric/manager';
import { readAttestation, readAttestations, type AttestationRecord } from '../storage/records';
import type { SubscriptionMonitor } from '../subscriptions/monitor';
import type { FeatureHandlers } from '../request-pipeline';
import { commissionedPeers, findPeer, nodeIdOf, readAdministrators, requireController } from '../nodes/peers';
import { administratorsOf, describeNode, type Administrator, type EndpointLike, type InventoryNode } from './describe';

/** How long one device may take to report its fabrics. */
const ADMINISTRATORS_TIMEOUT_MS = 3_000;
/** How long a list or get waits for live reads before it answers with what it knows. Reads go on in the background. */
const LIVE_READ_WAIT_MS = 4_000;
/** Live reads of administrators running at once, across all requests. */
const MAX_LIVE_READS = 8;
/**
 * How long a node's administrators count as current after a read. Device lists, detail pages, commands and lock events
 * all describe nodes; without this window each of them would ask every device again. A change of the device's fabric
 * count (shared with or removed from another ecosystem) makes the answer stale at once.
 */
export const ADMINISTRATORS_FRESH_MS = 30_000;

type Observed = {
  administrators: Administrator[];
  observedAt: string;
  /** When the read finished, for the freshness window. */
  readAt: number;
  /** The device's fabric count (subscribed, so always current) when it was read. */
  commissionedFabrics: number | undefined;
};

/** The number of fabrics the device has, from the subscription cache. Not fabric-scoped, so the cache holds it. */
const commissionedFabricsOf = (peer: ClientNode): number | undefined =>
  (peer.state as { operationalCredentials?: { commissionedFabrics?: number } }).operationalCredentials
    ?.commissionedFabrics;

/** A counting semaphore that hands a released slot straight to the next waiter, so the limit is never exceeded. */
function limiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (active < max) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

/**
 * The `inventory` operations: what the controller's commissioned peers look like, from the cache matter.js keeps. Only
 * the list of other administrators is read from the device (it is fabric-scoped, so the cache cannot hold it). Those
 * reads are limited to {@link MAX_LIVE_READS} at a time, one per node, and a request waits for them only briefly.
 */
export function inventoryHandlers(manager: FabricManager, monitor?: SubscriptionMonitor): FeatureHandlers {
  /** Last administrators and time a node answered, for nodes that are offline now. In memory only. */
  const lastObserved = new Map<string, Observed>();
  const inFlight = new Map<string, Promise<void>>();
  const limit = limiter(MAX_LIVE_READS);
  let knownFabricId: string | null = null;

  manager.onDetach(() => lastObserved.clear());

  /** Drops what was observed of nodes that are no longer in the fabric; all of it when the fabric itself changed. */
  function prune(fabricId: string | null, present: ReadonlySet<string>) {
    if (fabricId !== knownFabricId) lastObserved.clear();
    knownFabricId = fabricId;
    for (const nodeId of lastObserved.keys()) if (!present.has(nodeId)) lastObserved.delete(nodeId);
  }
  const presentNodes = () => {
    const controller = manager.controller;
    return new Set(controller?.running ? commissionedPeers(controller).map((peer) => nodeIdOf(peer) as string) : []);
  };
  manager.onFabricChange((status) => prune(status.fabricId, presentNodes()));

  /** True while the last answer is younger than the freshness window and the device's fabric count is unchanged. */
  function fresh(peer: ClientNode, nodeId: string): boolean {
    const observed = lastObserved.get(nodeId);
    if (!observed || Date.now() - observed.readAt >= ADMINISTRATORS_FRESH_MS) return false;
    return observed.commissionedFabrics === commissionedFabricsOf(peer);
  }

  /**
   * Starts a live read of the node's administrators, unless one is already running or the last answer is still fresh.
   * Never rejects.
   */
  function observe(peer: ClientNode, nodeId: string): Promise<void> {
    const running = inFlight.get(nodeId);
    if (running) return running;
    if (fresh(peer, nodeId)) return Promise.resolve();
    const reading = limit(async () => {
      try {
        const commissionedFabrics = commissionedFabricsOf(peer);
        const administrators = await readAdministrators(peer, ADMINISTRATORS_TIMEOUT_MS);
        lastObserved.set(nodeId, {
          administrators,
          observedAt: new Date().toISOString(),
          readAt: Date.now(),
          commissionedFabrics,
        });
      } catch {
        // Keep the previous answer: a slow device must not fail the whole list.
      }
    }).finally(() => inFlight.delete(nodeId));
    inFlight.set(nodeId, reading);
    return reading;
  }

  async function describe(
    peer: ClientNode,
    nodeId: string,
    attestation: AttestationRecord,
    waitUntil: Promise<void>,
  ): Promise<InventoryNode> {
    const reachable = peer.lifecycle.isOnline;
    // The derived health says more than the connection: a sleeping device is reachable in the node's sense too.
    const health = monitor?.health(peer)?.state;
    if (reachable) await Promise.race([observe(peer, nodeId), waitUntil]);
    const observed = lastObserved.get(nodeId);
    const cached = (peer.state as { operationalCredentials?: { fabrics?: unknown } }).operationalCredentials;
    return describeNode({
      nodeId,
      reachable: reachable || health === 'sleeping',
      endpoints: [...peer.endpoints] as unknown as EndpointLike[],
      attestation,
      administrators:
        observed?.administrators ?? administratorsOf(cached?.fabrics, peer.state.commissioning.fabricIndexOnPeer),
      observedAt: observed?.observedAt ?? null,
    });
  }

  /** Resolves after the live-read wait, so one request never waits longer than that for slow devices. */
  function waitBudget(): { until: Promise<void>; done: () => void } {
    let timer: NodeJS.Timeout | undefined;
    const until = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, LIVE_READ_WAIT_MS);
      timer.unref();
    });
    return { until, done: () => clearTimeout(timer) };
  }

  async function list(): Promise<OperationResponse<'inventory.list'>> {
    const status = manager.status();
    if (status.state !== 'initialized') return { fabricId: null, nodes: [] };
    const peers = commissionedPeers(requireController(manager));
    const ids = peers.map((peer) => nodeIdOf(peer) as string);
    prune(status.fabricId, new Set(ids));
    const attestationOf = await readAttestations(manager.backend);
    const budget = waitBudget();
    try {
      const nodes = await Promise.all(
        peers.map((peer, i) => describe(peer, ids[i], attestationOf(ids[i]), budget.until)),
      );
      return { fabricId: status.fabricId, nodes };
    } finally {
      budget.done();
    }
  }

  return {
    'inventory.list': list,
    'inventory.get': async ({ params }) => {
      const nodeId = (params as { nodeId: string }).nodeId;
      let peer: ClientNode;
      try {
        peer = findPeer(requireController(manager), nodeId);
      } catch (error) {
        if (error instanceof ApiError && error.code === 'not_found') lastObserved.delete(nodeId);
        throw error;
      }
      const budget = waitBudget();
      try {
        return await describe(peer, nodeId, await readAttestation(manager.backend, nodeId), budget.until);
      } finally {
        budget.done();
      }
    },
  };
}
