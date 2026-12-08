import type { ClientNode } from '@matter/main';
import { FanControl } from '@matter/main/clusters';
import { NodeConnectionState } from '@matter/main/node';
import { ReceivedStatusResponseError, Status } from '@matter/main/types';
import { prepareWrite, type WriteTarget } from './device-write';

const FAN_MODE = 0x0000;
const PERCENT_SETTING = 0x0002;
const target: WriteTarget = { endpointId: 1, clusterId: 0x0202, attributeId: FAN_MODE, value: 3 };

type Request = { timedRequest?: boolean; writeRequests: { path: { attributeId: number } }[] };

function peerWith(write: (request: Request) => Promise<unknown>, state = NodeConnectionState.Connected) {
  const endpoint = {
    number: 1,
    behaviors: { supported: { fanControl: { cluster: FanControl.Cluster } }, has: () => true },
  };
  return {
    lifecycle: { connectionState: state },
    endpoints: { has: (id: number) => id === 1, for: () => endpoint },
    interaction: { write },
  } as unknown as ClientNode;
}

const answering =
  (...statuses: { status: Status; received?: true }[]) =>
  async () =>
    statuses.map((entry) => ({ kind: 'attr-status', path: {}, ...entry }));
const throwing = (error: Error) => async () => {
  throw error;
};

describe('prepareWrite', () => {
  const send = async (write: (request: Request) => Promise<unknown>, extra: Partial<WriteTarget> = {}) => {
    const prepared = prepareWrite(peerWith(write), { ...target, ...extra });
    if (!prepared) throw new Error('not prepared');
    return prepared(new AbortController().signal);
  };

  it('prepares nothing without a session, an endpoint, the attribute or a fitting value', () => {
    const write = answering();
    expect(prepareWrite(peerWith(write, NodeConnectionState.Reconnecting), target)).toBeNull();
    expect(prepareWrite(peerWith(write), { ...target, endpointId: 2 })).toBeNull();
    expect(prepareWrite(peerWith(write), { ...target, clusterId: 0x0006 })).toBeNull();
    expect(prepareWrite(peerWith(write), { ...target, attributeId: 0x7f })).toBeNull();
    expect(prepareWrite(peerWith(write), { ...target, value: 'high' })).toBeNull();
    expect(prepareWrite(peerWith(write), { ...target, attributeId: PERCENT_SETTING, value: 101 })).toBeNull();
  });

  it.each([
    ['a success status', answering({ status: Status.Success, received: true }), { kind: 'accepted' }],
    [
      'an error status of the device',
      answering({ status: Status.ConstraintError, received: true }),
      { kind: 'rejected', status: 'CONSTRAINT_ERROR' },
    ],
    [
      'the first failure of a chunked write',
      answering(
        { status: Status.Success, received: true },
        { status: Status.UnsupportedWrite, received: true },
        { status: Status.Success, received: true },
      ),
      { kind: 'rejected', status: 'UNSUPPORTED_WRITE' },
    ],
    ['a status matter.js made up', answering({ status: Status.Failure }), { kind: 'uncertain' }],
    ['no status at all', answering(), { kind: 'uncertain' }],
    [
      'a status error of the device',
      throwing(ReceivedStatusResponseError.create(Status.NeedsTimedInteraction)),
      { kind: 'rejected', status: 'NEEDS_TIMED_INTERACTION' },
    ],
    ['a lost session', throwing(new Error('session closed')), { kind: 'uncertain' }],
  ])('reads %s', async (_case, write, expected) => {
    expect(await send(write)).toEqual(expected);
  });

  it('writes the addressed attribute, timed only when asked', async () => {
    const requests: Request[] = [];
    const write = async (request: Request) => {
      requests.push(request);
      return answering({ status: Status.Success, received: true })();
    };
    await send(write, { attributeId: PERCENT_SETTING, value: 40 });
    await send(write, { attributeId: PERCENT_SETTING, value: null, timed: true });
    expect(requests.map((request) => request.timedRequest)).toEqual([false, true]);
    expect(requests[0].writeRequests.map((entry) => entry.path.attributeId)).toEqual([PERCENT_SETTING]);
  });
});
