import { createMatterHarness, type MatterHarness } from '../testing/matter-harness.test-utils';
import { MatterSidecarStore } from './store';

describe('the sidecar storage in the plugin table', () => {
  let h: MatterHarness;
  let store: MatterSidecarStore;
  beforeEach(() => {
    h = createMatterHarness();
    store = new MatterSidecarStore(h.context);
  });
  afterEach(() => h.close());

  const set = (context: string[], values: Record<string, string>) => ({ type: 'set' as const, context, values });
  const commit = (...changes: Parameters<typeof set>[] extends never ? never : object[]) =>
    store.handle({ op: 'commit', changes: changes as never });
  const get = async (context: string[], key: string) => (await store.handle({ op: 'get', context, key })).value;

  it('round trips values, keys and contexts', async () => {
    await commit(
      set(['controller', 'fabrics'], { fabrics: '[1]', nextFabricIndex: '2' }),
      set(['controller', 'nodes', 'peer1', 'endpoints'], { a: 'x' }),
      set(['controller', 'nodes', 'peer2'], { b: 'y' }),
      set(['controllerX'], { c: 'z' }),
    );
    expect(await get(['controller', 'fabrics'], 'fabrics')).toBe('[1]');
    expect(await get(['controller', 'fabrics'], 'missing')).toBeNull();
    expect(await store.handle({ op: 'keys', context: ['controller', 'fabrics'] })).toEqual({
      keys: ['fabrics', 'nextFabricIndex'],
    });
    expect(await store.handle({ op: 'values', context: ['controller', 'nodes', 'peer2'] })).toEqual({
      values: { b: 'y' },
    });
    expect(await store.handle({ op: 'contexts', context: ['controller', 'nodes'] })).toEqual({
      contexts: ['peer1', 'peer2'],
    });
    expect(await store.handle({ op: 'contexts', context: [] })).toEqual({ contexts: ['controller', 'controllerX'] });
  });

  it('clears a context with everything below it, and only that', async () => {
    await commit(set(['a'], { k: '1' }), set(['a', 'b'], { k: '2' }), set(['ab'], { k: '3' }));
    await commit({ type: 'clear', context: ['a'] });
    expect([await get(['a'], 'k'), await get(['a', 'b'], 'k'), await get(['ab'], 'k')]).toEqual([null, null, '3']);
    await commit(set(['ab'], { l: '4' }), { type: 'delete', context: ['ab'], key: 'k' });
    expect(await store.handle({ op: 'values', context: ['ab'] })).toEqual({ values: { l: '4' } });
  });

  it('keeps every value encrypted with the host secrets', async () => {
    await commit(set(['controller', 'certificates'], { rootKeyPair: 'PRIVATE-KEY-MATERIAL' }));
    const rows = await h.tables.matterStorage.find();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('PRIVATE-KEY-MATERIAL');
    expect(rows[0].value).toBe(h.context.secrets.encrypt('PRIVATE-KEY-MATERIAL'));
    expect(await get(['controller', 'certificates'], 'rootKeyPair')).toBe('PRIVATE-KEY-MATERIAL');
  });

  it('applies a commit completely or not at all', async () => {
    await commit(set(['a'], { k: 'old' }));
    jest
      .spyOn(h.context.secrets, 'encrypt')
      .mockImplementationOnce((text) => `enc:${text}`)
      .mockImplementationOnce(() => {
        throw new Error('the database is gone');
      });
    await expect(commit(set(['a'], { k: 'new' }), set(['b'], { k: 'new' }))).rejects.toThrow('gone');
    expect(await get(['a'], 'k')).toBe('old');
    expect(await get(['b'], 'k')).toBeNull();
  });
});
