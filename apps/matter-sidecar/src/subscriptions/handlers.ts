import { DEFAULT_REQUEST_DEADLINE_MS, type OperationResponse } from '@attraccess/matter-contract';
import { ApiError } from '../api-error';
import type { FabricManager } from '../fabric/manager';
import { commissionedPeers, findPeer, requireController } from '../nodes/peers';
import type { FeatureHandlers } from '../request-pipeline';
import type { SubscriptionMonitor } from './monitor';

/** Time kept back from the caller's deadline, so the read answers with `timeout` before the request itself expires. */
const DEADLINE_MARGIN_MS = 500;

/**
 * The managed subscriptions' health, the snapshot of current values and the missed-event read. `subscriptions.create`
 * and `subscriptions.delete` have no handler: the sidecar subscribes to every node itself, and those operations keep
 * answering `unsupported_capability`.
 */
export function subscriptionHandlers(manager: FabricManager, monitor: SubscriptionMonitor): FeatureHandlers {
  /** The running controller's peers, or none while there is no fabric. */
  function peers() {
    const status = manager.status();
    const controller = manager.controller;
    if (status.state !== 'initialized' || !controller?.running) return { fabricId: status.fabricId, peers: [] };
    return { fabricId: status.fabricId, peers: commissionedPeers(controller) };
  }

  return {
    'subscriptions.list': (): OperationResponse<'subscriptions.list'> => {
      const { fabricId, peers: all } = peers();
      return { managed: true, fabricId, nodes: monitor.list(all) };
    },
    'nodes.state.list': (): OperationResponse<'nodes.state.list'> => {
      const { fabricId, peers: all } = peers();
      return { fabricId, nodes: all.flatMap((peer) => monitor.snapshot(peer) ?? []) };
    },
    'nodes.state.get': ({ params }) => {
      const peer = findPeer(requireController(manager), (params as { nodeId: string }).nodeId);
      const snapshot = monitor.snapshot(peer);
      if (!snapshot) throw new ApiError('fabric_absent', 'There is no fabric.');
      return snapshot;
    },
    'nodes.events.read': ({ params, body, signal }) => {
      const peer = findPeer(requireController(manager), (params as { nodeId: string }).nodeId);
      const { eventMin, deadlineMs } = body as { eventMin: string; deadlineMs?: number };
      const budget = Math.max(1, (deadlineMs ?? DEFAULT_REQUEST_DEADLINE_MS) - DEADLINE_MARGIN_MS);
      return monitor.readEvents(peer, BigInt(eventMin), budget, signal);
    },
  };
}
