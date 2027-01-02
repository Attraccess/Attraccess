import type { NodeHealth } from '@attraccess/matter-contract';
import type { ClientNode, ServerNode } from '@matter/main';
import { NodeConnectionState } from '@matter/main/node';
import { SubscriptionMonitor } from './monitor';

/** Just enough of a controller node for `observe`: no peers yet, a ready lifecycle and the `peers.added` observable. */
function fakeNode() {
  const added = new Set<(peer: ClientNode) => void>();
  const node = {
    env: { get: () => ({ change: { on: () => undefined, off: () => undefined } }) },
    lifecycle: { isReady: true },
    peers: Object.assign([], {
      added: {
        on: (listener: (peer: ClientNode) => void) => added.add(listener),
        off: (listener: (peer: ClientNode) => void) => added.delete(listener),
      },
    }),
  };
  return { node: node as unknown as ServerNode, announce: (peer: ClientNode) => added.forEach((add) => add(peer)) };
}

/** A peer still under construction. Watching it reads its state first, which is counted. */
function constructingPeer() {
  let constructed!: () => void;
  let reads = 0;
  const peer = {
    construction: new Promise<void>((resolve) => (constructed = resolve)),
    get state() {
      reads += 1;
      // Without a node ID the monitor keeps no tracker: the read is all this test needs.
      return { commissioning: { peerAddress: undefined } };
    },
  };
  return { peer: peer as unknown as ClientNode, constructed: () => constructed(), reads: () => reads };
}

/** A constructed peer in a connection state; a connected one has a subscription with a 60 s interval. */
function watchedPeer(connectionState: NodeConnectionState) {
  const connected = connectionState === NodeConnectionState.Connected;
  const observable = { on: () => undefined, off: () => undefined };
  return {
    construction: Promise.resolve(),
    state: { commissioning: { peerAddress: { nodeId: 5n } } },
    lifecycle: { connectionState, connectionStateChanged: observable },
    eventsOf: () => ({ subscriptionStatusChanged: observable, subscriptionAlive: observable }),
    behaviors: {
      has: () => false,
      internalsOf: () => (connected ? { activeSubscription: { active: { value: true }, maxInterval: 60 } } : {}),
    },
    endpoints: [],
  } as unknown as ClientNode;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('SubscriptionMonitor', () => {
  const monitor = () =>
    new SubscriptionMonitor({
      fabricId: () => '1',
      publish: { state: () => undefined, event: () => undefined, health: () => undefined },
      logger: () => undefined,
    });

  it('watches a peer once its construction finished', async () => {
    const { node, announce } = fakeNode();
    const release = monitor().observe(node);
    const { peer, constructed, reads } = constructingPeer();
    announce(peer);
    expect(reads()).toBe(0);
    constructed();
    await settle();
    expect(reads()).toBe(1);
    release();
  });

  it('does not watch a peer whose construction finished after the controller stopped', async () => {
    const { node, announce } = fakeNode();
    const release = monitor().observe(node);
    const { peer, constructed, reads } = constructingPeer();
    announce(peer);
    release();
    constructed();
    await settle();
    expect(reads()).toBe(0);
  });

  describe.each([
    ['stale', NodeConnectionState.Connected],
    ['unreachable', NodeConnectionState.Disconnected],
  ] as const)('a node that turns %s', (state, connectionState) => {
    async function silentNode() {
      let now = Date.parse('2026-12-01T10:00:00.000Z');
      const reports: NodeHealth[] = [];
      const subscriptions = new SubscriptionMonitor({
        fabricId: () => '1',
        publish: { state: () => undefined, event: () => undefined, health: (report) => reports.push(report) },
        logger: () => undefined,
        now: () => new Date(now),
        sweepMs: 5,
      });
      const { node, announce } = fakeNode();
      const release = subscriptions.observe(node);
      const peer = watchedPeer(connectionState);
      announce(peer);
      await settle();
      expect(subscriptions.health(peer)?.state).not.toBe(state);
      reports.length = 0;
      const sweep = () => new Promise((resolve) => setTimeout(resolve, 25));
      return { subscriptions, peer, reports, release, sweep, silence: () => (now += 24 * 3_600_000) };
    }

    it('is reported once when a read sees it first', async () => {
      const { subscriptions, peer, reports, release, sweep, silence } = await silentNode();
      silence();
      expect(subscriptions.health(peer)).toMatchObject({ state });
      expect(reports).toEqual([expect.objectContaining({ nodeId: '5', state })]);
      subscriptions.health(peer);
      await sweep();
      expect(reports).toHaveLength(1);
      release();
    });

    it('is reported once when the sweep sees it first', async () => {
      const { subscriptions, peer, reports, release, sweep, silence } = await silentNode();
      silence();
      await sweep();
      expect(subscriptions.health(peer)).toMatchObject({ state });
      expect(reports).toEqual([expect.objectContaining({ nodeId: '5', state })]);
      release();
    });
  });
});
