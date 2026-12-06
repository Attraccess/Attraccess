import { storageServerMessageSchema, type StorageServerMessage } from '@attraccess/matter-contract';
import { ChannelStorageBackend } from './channel';

describe('ChannelStorageBackend', () => {
  const setup = (timeoutMs?: number) => {
    const sent: StorageServerMessage[] = [];
    let drops = 0;
    const backend = new ChannelStorageBackend(
      (message) => sent.push(storageServerMessageSchema.parse(message)),
      () => (drops += 1),
      timeoutMs,
    );
    const answer = (index: number, result: Record<string, unknown>) =>
      backend.settle({ type: 'response', id: (sent[index] as { id: number }).id, result });
    return { backend, sent, answer, drops: () => drops };
  };
  const unavailable = { code: 'storage_unavailable' };

  it('matches each answer to its request, in any order', async () => {
    const { backend, sent, answer, drops } = setup();
    const value = backend.get(['a'], 'k');
    const keys = backend.keys(['a']);
    const values = backend.values(['a']);
    const contexts = backend.contexts([]);
    const committed = backend.commit([{ type: 'delete', context: ['a'], key: 'k' }]);
    expect(sent.map((message) => message.type === 'request' && message.request.op)).toEqual([
      'get',
      'keys',
      'values',
      'contexts',
      'commit',
    ]);

    answer(4, {});
    answer(3, { contexts: ['a'] });
    answer(2, { values: { k: '1' } });
    answer(1, { keys: ['k'] });
    answer(0, { value: null });

    expect(await Promise.all([value, keys, values, contexts, committed])).toEqual([
      null,
      ['k'],
      { k: '1' },
      ['a'],
      undefined,
    ]);
    // An answer nobody waits for is ignored.
    answer(0, { value: null });
    expect(drops()).toBe(0);
  });

  it('fails the request and drops the channel on a failure answer', async () => {
    const { backend, drops } = setup();
    const committed = backend.commit([{ type: 'clear', context: [] }]);
    backend.settle({ type: 'failure', id: 1, message: 'disk full' });
    await expect(committed).rejects.toMatchObject(unavailable);
    expect(drops()).toBe(1);
  });

  it('fails every waiting and later request as soon as one fails, before the channel has closed', async () => {
    const { backend, sent, drops } = setup();
    const first = backend.commit([{ type: 'clear', context: ['a'] }]);
    const second = backend.commit([{ type: 'clear', context: ['b'] }]);
    backend.settle({ type: 'failure', id: 1, message: 'disk full' });
    await expect(first).rejects.toMatchObject(unavailable);
    await expect(second).rejects.toMatchObject(unavailable);
    // The socket is still closing: nothing more is sent over it.
    await expect(backend.commit([{ type: 'clear', context: ['c'] }])).rejects.toMatchObject(unavailable);
    expect(sent).toHaveLength(2);
    // A late answer to a request that was already failed does not drop the channel twice.
    backend.settle({ type: 'response', id: 2, result: {} });
    backend.settle({ type: 'failure', id: 2, message: 'late' });
    expect(drops()).toBe(1);
  });

  it('drops the channel once when several requests time out', async () => {
    const { backend, drops } = setup(20);
    const results = [backend.get([], 'a'), backend.get([], 'b')];
    for (const result of results) await expect(result).rejects.toMatchObject(unavailable);
    expect(drops()).toBe(1);
  });

  it('refuses a context too long for the plugin without sending it or dropping the channel', async () => {
    const { backend, sent, drops } = setup();
    const long = Array(5).fill('x'.repeat(127));
    await expect(backend.keys(long)).rejects.toMatchObject({ code: 'internal_error' });
    await expect(backend.commit([{ type: 'set', context: long, values: { k: 'v' } }])).rejects.toMatchObject({
      code: 'internal_error',
    });
    expect(sent).toHaveLength(0);
    expect(drops()).toBe(0);
  });

  it('drops the channel on an answer of the wrong shape', async () => {
    const { backend, answer, drops } = setup();
    const value = backend.get([], 'k');
    answer(0, { keys: [] });
    await expect(value).rejects.toMatchObject(unavailable);
    expect(drops()).toBe(1);
  });

  it('drops the channel when a request is not answered in time', async () => {
    const { backend, drops } = setup(20);
    await expect(backend.get([], 'k')).rejects.toMatchObject(unavailable);
    expect(drops()).toBe(1);
  });

  it('fails waiting and later requests once the channel is lost', async () => {
    const { backend, sent } = setup();
    const waiting = backend.get([], 'k');
    backend.lose();
    await expect(waiting).rejects.toMatchObject(unavailable);
    await expect(backend.keys([])).rejects.toMatchObject(unavailable);
    expect(sent).toHaveLength(1);
  });
});
