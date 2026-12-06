import { storageChangeSchema, type StorageChange } from '@attraccess/matter-contract';
import { MemoryStorageBackend } from './backend';
import { PluginStorageDriver } from './driver';

describe('the matter.js storage driver', () => {
  const setup = () => {
    const backend = new MemoryStorageBackend();
    const commits: StorageChange[][] = [];
    const commit = backend.commit.bind(backend);
    backend.commit = async (changes) => {
      commits.push(structuredClone(changes));
      await commit(changes);
    };
    return { backend, commits, driver: new PluginStorageDriver(backend, 'controller') };
  };

  it('round-trips matter.js values below its namespace', async () => {
    const { backend, driver, commits } = setup();
    const value = { id: 18_446_744_073_709_551_615n, key: new Uint8Array([1, 2, 255]), list: [1, 'two', null, true] };

    await driver.set(['fabrics'], 'one', value);
    await driver.set(['nodes', 'peer1'], { a: 1, b: 'two' });

    expect(await driver.get(['fabrics'], 'one')).toEqual(value);
    expect(await driver.get(['fabrics'], 'none')).toBeUndefined();
    expect(await driver.has(['fabrics'], 'one')).toBe(true);
    expect(await driver.has(['fabrics'], 'none')).toBe(false);
    expect(await driver.keys(['nodes', 'peer1'])).toEqual(['a', 'b']);
    expect(await driver.values(['nodes', 'peer1'])).toEqual({ a: 1, b: 'two' });
    expect(await driver.contexts([])).toEqual(['fabrics', 'nodes']);
    expect([...backend.entries.keys()]).toEqual(['controller.fabrics', 'controller.nodes.peer1']);
    for (const change of commits.flat()) expect(storageChangeSchema.safeParse(change).error).toBeUndefined();

    await driver.delete(['nodes', 'peer1'], 'a');
    expect(await driver.keys(['nodes', 'peer1'])).toEqual(['b']);
    await driver.clearAll(['nodes']);
    expect(await driver.contexts([])).toEqual(['fabrics']);
  });

  it('writes nothing for a set of no values', async () => {
    const { driver, commits } = setup();
    await driver.set(['empty'], {});
    expect(commits).toEqual([]);
  });

  it('sends a transaction as one commit, only when it commits, and lets it read its own writes', async () => {
    const { driver, commits } = setup();
    await driver.set(['a'], { kept: 1, gone: 2 });
    await driver.set(['b', 'c'], { deep: 3 });
    commits.length = 0;

    const transaction = driver.begin();
    transaction.set(['a'], 'added', 4);
    transaction.delete(['a'], 'gone');
    transaction.clearAll(['b']);

    expect(await transaction.values(['a'])).toEqual({ kept: 1, added: 4 });
    expect(await transaction.keys(['a'])).toEqual(['kept', 'added']);
    expect(await transaction.get(['a'], 'added')).toBe(4);
    expect(await transaction.has(['a'], 'gone')).toBe(false);
    expect(await transaction.values(['b', 'c'])).toEqual({});
    // Nothing left the driver yet.
    expect(commits).toEqual([]);
    expect(await driver.values(['a'])).toEqual({ kept: 1, gone: 2 });

    await transaction.commit();

    expect(commits).toHaveLength(1);
    expect(commits[0].map((change) => change.type)).toEqual(['set', 'delete', 'clear']);
    expect(await driver.values(['a'])).toEqual({ kept: 1, added: 4 });
    expect(await driver.values(['b', 'c'])).toEqual({});
  });

  it('lists the contexts a transaction creates or removes before it commits', async () => {
    const { driver } = setup();
    await driver.set(['nodes', 'peer1'], { a: 1 });
    await driver.set(['nodes', 'peer2', 'endpoint'], { b: 2 });
    await driver.set(['nodes', 'peer2'], { c: 3 });
    await driver.set(['fabrics'], { f: 1 });

    const transaction = driver.begin();
    transaction.set(['sessions', 'one'], 's', 1);
    transaction.set(['empty'], {});
    transaction.clearAll(['nodes', 'peer1']);
    transaction.delete(['nodes', 'peer2'], 'c');
    expect((await transaction.contexts([])).sort()).toEqual(['fabrics', 'nodes', 'sessions']);
    // peer2 still holds its endpoint context after its last key was deleted.
    expect(await transaction.contexts(['nodes'])).toEqual(['peer2']);

    transaction.clearAll(['nodes', 'peer2', 'endpoint']);
    expect(await transaction.contexts(['nodes'])).toEqual([]);
    expect((await transaction.contexts([])).sort()).toEqual(['fabrics', 'sessions']);

    transaction.clearAll([]);
    transaction.set(['nodes', 'peer3'], 'n', 1);
    expect(await transaction.contexts([])).toEqual(['nodes']);
    expect(await transaction.contexts(['nodes'])).toEqual(['peer3']);

    await transaction.commit();
    expect(await driver.contexts([])).toEqual(['nodes']);
    expect(await driver.contexts(['nodes'])).toEqual(['peer3']);
  });

  it('writes nothing of a transaction that is rolled back or refused', async () => {
    const { backend, driver } = setup();
    await driver.set(['a'], { value: 1 });

    const aborted = driver.begin();
    aborted.set(['a'], 'value', 2);
    aborted[Symbol.dispose]();
    expect(await driver.get(['a'], 'value')).toBe(1);

    backend.commit = () => Promise.reject(new Error('storage gone'));
    const refused = driver.begin();
    refused.set(['a'], 'value', 3);
    refused.set(['d'], 'other', 3);
    await expect(refused.commit()).rejects.toThrow('storage gone');
    expect(await driver.get(['a'], 'value')).toBe(1);
    expect(await driver.contexts([])).toEqual(['a']);
  });
});
