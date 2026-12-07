import type { ClientNode } from '@matter/main';
import { DoorLock, OnOff } from '@matter/main/clusters';
import { NodeConnectionState } from '@matter/main/node';
import { Status, StatusResponseError, ReceivedStatusResponseError } from '@matter/main/types';
import { prepareInvoke } from './device-invoke';
import { statusName } from './status';

const target = { endpointId: 1, clusterId: 0x0006, commandId: 0x01, payload: {} };

function peerWith(invoke: () => AsyncIterable<unknown>, state = NodeConnectionState.Connected) {
  const endpoint = {
    number: 1,
    behaviors: { supported: { onOff: { cluster: OnOff.Cluster } }, has: () => true },
  };
  return {
    lifecycle: { connectionState: state },
    endpoints: { has: (id: number) => id === 1, for: () => endpoint },
    interaction: { invoke },
  } as unknown as ClientNode;
}

const answering = (...entries: unknown[]) =>
  async function* () {
    yield entries;
  };
const throwing = (error: Error) =>
  // eslint-disable-next-line require-yield
  async function* () {
    throw error;
  };

describe('prepareInvoke', () => {
  const send = async (invoke: () => AsyncIterable<unknown>) => {
    const prepared = prepareInvoke(peerWith(invoke), target);
    if (!prepared) throw new Error('not prepared');
    return prepared(new AbortController().signal);
  };

  it('prepares nothing without a session, an endpoint or the command', () => {
    const invoke = answering();
    expect(prepareInvoke(peerWith(invoke, NodeConnectionState.Reconnecting), target)).toBeNull();
    expect(prepareInvoke(peerWith(invoke), { ...target, endpointId: 2 })).toBeNull();
    expect(prepareInvoke(peerWith(invoke), { ...target, commandId: 0x7f })).toBeNull();
    expect(prepareInvoke(peerWith(invoke), { ...target, clusterId: 0x0008 })).toBeNull();
  });

  it.each([
    ['a success status', answering({ kind: 'cmd-status', status: Status.Success }), { kind: 'accepted' }],
    ['a response', answering({ kind: 'cmd-response' }), { kind: 'accepted' }],
    [
      'an error status of the device',
      answering({ kind: 'cmd-status', status: Status.UnsupportedCommand, received: true }),
      { kind: 'rejected', status: 'UNSUPPORTED_COMMAND' },
    ],
    ['a status matter.js made up', answering({ kind: 'cmd-status', status: Status.Failure }), { kind: 'uncertain' }],
    ['no entry at all', answering(), { kind: 'uncertain' }],
    [
      'a status error of the device',
      throwing(ReceivedStatusResponseError.create(Status.Busy)),
      { kind: 'rejected', status: 'BUSY' },
    ],
    ['a local status error', throwing(StatusResponseError.create(Status.Busy)), { kind: 'uncertain' }],
    ['a lost session', throwing(new Error('session closed')), { kind: 'uncertain' }],
  ])('reads %s', async (_case, invoke, expected) => {
    expect(await send(invoke)).toEqual(expected);
  });

  it('sends a timed invoke when asked, and when the command requires one', async () => {
    const requests: { timedRequest?: boolean }[] = [];
    const recording = (request: { timedRequest?: boolean }) => {
      requests.push(request);
      return answering({ kind: 'cmd-status', status: Status.Success })();
    };
    const plain = prepareInvoke(peerWith(recording as never), target);
    const timed = prepareInvoke(peerWith(recording as never), { ...target, timed: true });
    await plain?.(new AbortController().signal);
    await timed?.(new AbortController().signal);
    expect(requests.map((request) => request.timedRequest)).toEqual([false, true]);

    const lockEndpoint = {
      number: 1,
      behaviors: { supported: { doorLock: { cluster: DoorLock.Cluster } }, has: () => true },
    };
    const lockPeer = {
      lifecycle: { connectionState: NodeConnectionState.Connected },
      endpoints: { has: () => true, for: () => lockEndpoint },
      interaction: { invoke: recording },
    } as unknown as ClientNode;
    await prepareInvoke(lockPeer, { endpointId: 1, clusterId: 0x0101, commandId: 0x00, payload: {} })?.(
      new AbortController().signal,
    );
    expect(requests[2].timedRequest).toBe(true);
  });

  it('names a status the specification does not', () => {
    expect(statusName(Status.ConstraintError)).toBe('CONSTRAINT_ERROR');
    expect(statusName(250)).toBe('STATUS_250');
  });
});
