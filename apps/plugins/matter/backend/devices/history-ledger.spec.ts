import { matterStorage, type MatterTables } from '../plugin-storage/access';
import { fakeContext } from '../testing/matter-harness.test-utils';
import { EVENT_KEY_RETENTION_MS, KEY_RETENTION_MS, pruneKeys, saveRow } from './history-ledger';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const DAY = 24 * 60 * 60_000;

describe('history ledger pruning', () => {
  let tables: MatterTables;

  beforeEach(() => {
    tables = matterStorage(fakeContext().context).tables;
  });

  const keys = async () => (await tables.historyKeys.find()).map((row) => row.key).sort();
  const add = (key: string, createdAt: string) => tables.historyKeys.insert({ key, createdAt });
  const recovering = (node: string, recoverFrom: string | null) =>
    saveRow(
      tables,
      {
        node,
        lastEventNumber: '3',
        recoverFrom,
        unobservedSince: recoverFrom === null ? null : ago(3 * DAY),
        knownHealthState: null,
        commissionedFabrics: null,
        updatedAt: NOW.toISOString(),
      },
      NOW.toISOString(),
    );

  it('drops event keys after two days and every other key after 30', async () => {
    await add('event:4242:5:1', ago(EVENT_KEY_RETENTION_MS + 1));
    await add('event:4242:5:2', ago(EVENT_KEY_RETENTION_MS - 1));
    await add('health:4242:5:unreachable:1', ago(EVENT_KEY_RETENTION_MS + 1));
    await add('health:4242:5:unreachable:2', ago(KEY_RETENTION_MS + 1));
    await add('gap:4242:5:4:7', ago(KEY_RETENTION_MS - 1));
    await pruneKeys(tables, NOW);
    expect(await keys()).toEqual(['event:4242:5:2', 'gap:4242:5:4:7', 'health:4242:5:unreachable:1']);
  });

  it('keeps the event keys of a node that still recovers, up to the longer retention', async () => {
    await recovering('4242:6', '4');
    await recovering('4242:5', null);
    await add('event:4242:6:1', ago(EVENT_KEY_RETENTION_MS + 1));
    await add('event:4242:6:2', ago(KEY_RETENTION_MS + 1));
    // Another node whose key starts like the recovering one's is not kept with it.
    await add('event:4242:60:1', ago(EVENT_KEY_RETENTION_MS + 1));
    await add('event:4242:5:1', ago(EVENT_KEY_RETENTION_MS + 1));
    await pruneKeys(tables, NOW);
    expect(await keys()).toEqual(['event:4242:6:1']);
    // Once its recovery ended they go like any other.
    await recovering('4242:6', null);
    await pruneKeys(tables, NOW);
    expect(await keys()).toEqual([]);
  });
});
