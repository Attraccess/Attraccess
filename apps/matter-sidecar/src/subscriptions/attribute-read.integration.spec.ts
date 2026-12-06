import type { ClientNode } from '@matter/main';
import { OnOff } from '@matter/main/clusters';
import { NodeConnectionState } from '@matter/main/node';
import { readAttributes } from './attribute-read';

const address = { clusterId: 0x0006, attributeId: 0 };

function peerWith(read: () => AsyncIterable<unknown>, state = NodeConnectionState.Connected) {
  const endpoint = {
    number: 1,
    behaviors: { supported: { onOff: { cluster: OnOff.Cluster } }, has: () => true },
  };
  return {
    lifecycle: { connectionState: state },
    endpoints: { has: (id: number) => id === 1, for: () => endpoint },
    interaction: { read },
  } as unknown as ClientNode;
}

const reports = (...entries: unknown[]) =>
  async function* () {
    yield (async function* () {
      yield* entries;
    })();
  };

const run = (peer: ClientNode, input = { endpointId: 1, attributes: [address] } as Record<string, unknown>) =>
  readAttributes({ peer, fabricId: '1', nodeId: '5' }, input as never, jest.fn());

describe('readAttributes', () => {
  it('returns and publishes the values the device answered, leaving out the rest', async () => {
    const publish = jest.fn();
    const peer = peerWith(
      reports(
        { kind: 'attr-status', path: address, status: 1 },
        { kind: 'attr-value', path: { clusterId: 6, attributeId: 0 }, value: true },
        { kind: 'attr-value', path: { clusterId: 6, attributeId: 1 }, value: () => undefined },
      ),
    );
    const result = await readAttributes(
      { peer, fabricId: '1', nodeId: '5' },
      { endpointId: 1, attributes: [address] },
      publish,
    );
    expect(result.values).toEqual([{ clusterId: 6, attributeId: 0, value: true }]);
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ nodeId: '5', fabricId: '1', value: true, source: 'read' }),
    );
  });

  it('reads nothing for attributes the endpoint does not have', async () => {
    const read = jest.fn();
    const result = await run(peerWith(read), { endpointId: 1, attributes: [{ clusterId: 0x0008, attributeId: 0 }] });
    expect(result.values).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ['validation_failed', peerWith(reports()), { endpointId: 1, attributes: [{ clusterId: 31, attributeId: 0 }] }],
    ['not_found', peerWith(reports()), { endpointId: 7, attributes: [address] }],
    ['device_unreachable', peerWith(reports(), NodeConnectionState.Disconnected), undefined],
    [
      'device_unreachable',
      peerWith(() => {
        throw new Error('no session');
      }),
      undefined,
    ],
    [
      'timeout',
      // eslint-disable-next-line require-yield
      peerWith(async function* () {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }),
      { endpointId: 1, attributes: [address], deadlineMs: 1 },
    ],
  ])('refuses with %s', async (code, peer, input) => {
    await expect(run(peer, input)).rejects.toMatchObject({ code });
  });
});
