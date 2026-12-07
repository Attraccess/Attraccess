import type { CommandOutcomePayload } from '@attraccess/matter-contract';
import type { InvokeAnswer } from './device-invoke';
import { CommandInvoker, type CommandInput, type InvokerOptions, type WriteInput } from './invoker';
import { OutcomeCache } from './outcome-cache';

const input: CommandInput = {
  requestId: '00000000-0000-4000-8000-000000000001',
  endpointId: 1,
  clusterId: 6,
  commandId: 1,
  payload: {},
};
const CORRELATION = '00000000-0000-4000-8000-00000000000c';

function deferred() {
  let resolve!: (answer: InvokeAnswer) => void;
  const promise = new Promise<InvokeAnswer>((done) => (resolve = done));
  return { promise, resolve };
}

function setup(send: () => Promise<InvokeAnswer>, options: Partial<InvokerOptions> = {}) {
  const published: CommandOutcomePayload[] = [];
  const sends = jest.fn(send);
  const logger = jest.fn();
  const invoker = new CommandInvoker({
    prepare: () => sends,
    fabricId: () => '1',
    publish: (payload) => published.push(payload),
    logger,
    ...options,
  });
  const invoke = (extra: Partial<CommandInput> = {}, signal = new AbortController().signal) =>
    invoker.invoke('5', { ...input, ...extra }, CORRELATION, signal);
  return { invoke, sends, published, logger };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('CommandInvoker', () => {
  it('answers and publishes acceptance, and never sends a repeated request again', async () => {
    const { invoke, sends, published } = setup(async () => ({ kind: 'accepted' }));
    const first = await invoke();
    expect(first).toMatchObject({ requestId: input.requestId, outcome: 'accepted', reportedAt: null });
    expect(await invoke()).toEqual(first);
    expect(sends).toHaveBeenCalledTimes(1);
    expect(published).toEqual([{ ...first, nodeId: '5', endpointId: 1, fabricId: '1' }]);
  });

  it('never answers a reused request ID with the outcome of another command', async () => {
    const { invoke, sends } = setup(async () => ({ kind: 'accepted' }));
    await invoke();
    expect(await invoke({ commandId: 0 })).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    expect(await invoke({ payload: { level: 1 } })).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    expect(await invoke({ deadlineMs: 3_000 })).toMatchObject({ outcome: 'accepted' });
    expect(sends).toHaveBeenCalledTimes(1);
  });

  it('carries the device status of a rejection', async () => {
    const { invoke } = setup(async () => ({ kind: 'rejected', status: 'CONSTRAINT_ERROR' }));
    expect(await invoke()).toMatchObject({ outcome: 'failed', failureCode: 'CONSTRAINT_ERROR', acceptedAt: null });
  });

  it.each([
    ['cannot be prepared', () => null],
    [
      'has no controller or node',
      () => {
        throw new Error('There is no fabric.');
      },
    ],
  ])('says not_sent when the command %s', async (_case, prepare) => {
    const { invoke, sends } = setup(async () => ({ kind: 'accepted' }), { prepare, fabricId: () => null });
    expect(await invoke()).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    expect(sends).not.toHaveBeenCalled();
  });

  it('does not send once the request is already over', async () => {
    const { invoke, sends } = setup(async () => ({ kind: 'accepted' }));
    const over = new AbortController();
    over.abort();
    expect(await invoke({}, over.signal)).toMatchObject({ failureCode: 'not_sent' });
    expect(sends).not.toHaveBeenCalled();
  });

  it('answers a repeat of an invoke in flight with uncertain', async () => {
    const answer = deferred();
    const { invoke, sends } = setup(() => answer.promise);
    const first = invoke();
    expect(await invoke()).toMatchObject({ outcome: 'uncertain' });
    answer.resolve({ kind: 'accepted' });
    expect(await first).toMatchObject({ outcome: 'accepted' });
    expect(sends).toHaveBeenCalledTimes(1);
  });

  it('says uncertain at the deadline and publishes the answer that arrives later', async () => {
    const answer = deferred();
    const { invoke, published, logger } = setup(() => answer.promise);
    expect(await invoke({ deadlineMs: 1 })).toMatchObject({ outcome: 'uncertain' });
    answer.resolve({ kind: 'rejected', status: 'FAILURE' });
    await flush();
    expect(published.map((payload) => payload.outcome)).toEqual(['uncertain', 'failed']);
    expect(logger).toHaveBeenCalledWith('warn', expect.any(String), expect.objectContaining({ answer: 'rejected' }));
    expect(await invoke()).toMatchObject({ outcome: 'failed', failureCode: 'FAILURE' });
  });

  it('publishes nothing further when the late answer is unknown too', async () => {
    const answer = deferred();
    const { invoke, published } = setup(() => answer.promise);
    await invoke({ deadlineMs: 1 });
    answer.resolve({ kind: 'uncertain' });
    await flush();
    expect(published).toHaveLength(1);
  });
});

describe('CommandInvoker writes', () => {
  const write: WriteInput = {
    requestId: '00000000-0000-4000-8000-000000000002',
    endpointId: 1,
    clusterId: 0x0202,
    attributeId: 0,
    value: 3,
  };

  function setupWrite(send: () => Promise<InvokeAnswer>, options: Partial<InvokerOptions> = {}) {
    const published: CommandOutcomePayload[] = [];
    const sends = jest.fn(send);
    const prepareWrite = jest.fn(() => sends);
    const invoker = new CommandInvoker({
      prepare: () => sends,
      prepareWrite,
      fabricId: () => '1',
      publish: (payload) => published.push(payload),
      logger: jest.fn(),
      ...options,
    });
    const signal = new AbortController().signal;
    return {
      write: (extra: Partial<WriteInput> = {}) => invoker.write('5', { ...write, ...extra }, CORRELATION, signal),
      invoke: (extra: Partial<CommandInput> = {}) => invoker.invoke('5', { ...input, ...extra }, CORRELATION, signal),
      sends,
      prepareWrite,
      published,
    };
  }

  it('writes once per request ID and publishes the outcome like an invoke', async () => {
    const { write: send, sends, published, prepareWrite } = setupWrite(async () => ({ kind: 'accepted' }));
    const first = await send({ timed: true });
    expect(first).toMatchObject({ requestId: write.requestId, outcome: 'accepted' });
    expect(prepareWrite).toHaveBeenCalledWith('5', expect.objectContaining({ attributeId: 0, value: 3, timed: true }));
    expect(await send()).toEqual(first);
    expect(await send({ value: 4 })).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    expect(sends).toHaveBeenCalledTimes(1);
    expect(published).toEqual([{ ...first, nodeId: '5', endpointId: 1, fabricId: '1' }]);
  });

  it('never answers a write with the outcome of an invoke under the same request ID', async () => {
    const { write: send, invoke, sends } = setupWrite(async () => ({ kind: 'accepted' }));
    await invoke({ requestId: write.requestId, clusterId: 0x0202, commandId: 0 });
    expect(await send()).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    expect(sends).toHaveBeenCalledTimes(1);
  });

  it('carries the device status of a rejected write', async () => {
    const { write: send } = setupWrite(async () => ({ kind: 'rejected', status: 'UNSUPPORTED_WRITE' }));
    expect(await send()).toMatchObject({ outcome: 'failed', failureCode: 'UNSUPPORTED_WRITE' });
  });

  it('says not_sent when writes cannot be prepared at all', async () => {
    const { write: send, sends } = setupWrite(async () => ({ kind: 'accepted' }), { prepareWrite: undefined });
    expect(await send()).toMatchObject({ outcome: 'failed', failureCode: 'not_sent' });
    expect(sends).not.toHaveBeenCalled();
  });
});

describe('OutcomeCache', () => {
  const result = { requestId: 'a', outcome: 'accepted' as const, acceptedAt: null, reportedAt: null };

  it('forgets entries after the time to live', () => {
    let now = 0;
    const cache = new OutcomeCache(() => now, 1_000);
    cache.set('a', 't', result);
    now = 999;
    expect(cache.get('a')?.result).toBe(result);
    now = 1_000;
    expect(cache.get('a')).toBeUndefined();
  });

  it('stays bounded and drops the oldest settled entry before one in flight', () => {
    const cache = new OutcomeCache(() => 0, 1_000, 2);
    cache.set('flying', 't', null);
    cache.set('a', 't', result);
    cache.set('b', 't', result);
    expect(cache.size).toBe(2);
    expect(cache.get('flying')).toBeDefined();
    expect(cache.get('a')).toBeUndefined();
    cache.set('b', 't', null);
    cache.set('c', 't', null);
    expect(cache.size).toBe(2);
    expect(cache.get('flying')).toBeUndefined();
  });
});
