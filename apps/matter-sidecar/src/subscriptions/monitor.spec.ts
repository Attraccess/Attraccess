import type { ClientNode, ServerNode } from '@matter/main';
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
});
