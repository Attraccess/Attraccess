import { ResourceType } from '@attraccess/application-models';
import { Resource } from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';
import type { NewDesiredState } from '../../../devices/desired-state/desired-state-store.port';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { desiredStateStoreFor } from './desired-state-store.test-fixture';
import type { TypeOrmDesiredStateStore } from './typeorm-desired-state.store';

const plug = { provider: 'acme', deviceId: 'plug' };
const lamp = { provider: 'acme', deviceId: 'lamp' };
const entry = (action: string, state: string, value: boolean | number, more: Partial<NewDesiredState> = {}) => ({
  ...plug,
  part: 'main',
  action,
  arguments: {},
  effects: [{ state, value }],
  onlyOff: false,
  refused: false,
  delivered: true,
  attemptId: null,
  resourceId: null,
  ...more,
});

describe('TypeOrmDesiredStateStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmDesiredStateStore;
  const actions = async () => (await store.entries(plug)).map(({ part, action }) => `${part}/${action}`);
  const attempt = async (id: string) => {
    await source.getRepository(Resource).save({ id: 1, name: 'Saw', type: ResourceType.Machine });
    await source.query(
      `INSERT INTO "resource_usage_lifecycle_attempt"
         ("id", "resourceId", "kind", "transitionTime", "formSubmissions", "billingItems")
       VALUES ($1, 1, 'start', now(), '[]', '[]')`,
      [id],
    );
  };
  const finish = (id: string) => source.query(`DELETE FROM "resource_usage_lifecycle_attempt" WHERE "id" = $1`, [id]);

  beforeEach(async () => {
    source = await createTestDataSource();
    store = desiredStateStoreFor(source);
  });
  afterEach(() => closeTestDataSource(source));

  it('keeps the newest entry of every state of every part', async () => {
    await store.add(entry('on', 'on', true));
    await store.add(entry('dim', 'level', 40));
    await store.add(entry('on', 'on', true, { part: 'second' }));
    await store.add(entry('off', 'on', false));
    expect(await actions()).toEqual(['main/dim', 'second/on', 'main/off']);
    expect((await store.entries(plug))[0]).toEqual({
      ...entry('dim', 'level', 40),
      id: expect.any(Number),
      createdAt: expect.any(Date),
    });
  });

  it('keeps what was before for as long as an attempt may be undone', async () => {
    await attempt('start');
    await store.add(entry('off', 'on', false));
    await store.add(entry('on', 'on', true, { attemptId: 'start' }));
    expect(await actions()).toEqual(['main/off', 'main/on']);
    await store.undoAttempt('start');
    expect(await actions()).toEqual(['main/off']);
  });

  it('settles what an attempt set once it is finished, and replaces what was before with the next entry', async () => {
    await attempt('start');
    await store.add(entry('off', 'on', false));
    await store.add(entry('on', 'on', true, { attemptId: 'start' }));
    await finish('start');
    expect((await store.entries(plug)).map(({ attemptId }) => attemptId)).toEqual([null, null]);
    await store.add(entry('dim', 'level', 1));
    expect(await actions()).toEqual(['main/on', 'main/dim']);
  });

  it('writes nothing for an attempt that was undone meanwhile', async () => {
    await store.add(entry('on', 'on', true, { attemptId: 'gone' }));
    expect(await store.entries()).toEqual([]);
  });

  it('makes what a device refused count once the session ended all the same', async () => {
    await attempt('end');
    await store.add(entry('off', 'on', false, { attemptId: 'end', refused: true }));
    await store.settleEnd('end', { despiteFailure: true, idleResourceId: null });
    expect(await store.entries(plug)).toEqual([expect.objectContaining({ refused: false, delivered: false })]);
  });

  it('makes only "off" count of what a device refused once the session ended as usual', async () => {
    await attempt('other');
    await attempt('end');
    const refused = { attemptId: 'end', refused: true };
    await store.add(entry('off', 'on', false, { attemptId: 'other', refused: true }));
    await store.add(entry('dim', 'level', 40, { ...refused, part: 'second' }));
    await store.add({
      ...entry('set', 'on', false, { ...refused, part: 'third' }),
      effects: [
        { state: 'on', value: false },
        { state: 'level', value: 40 },
      ],
    });
    await store.add(entry('off', 'on', false, { attemptId: 'end', part: 'fourth' }));
    await store.add({ ...entry('lost', 'on', false, { ...refused, part: 'fifth' }), effects: null });
    await store.settleEnd('end', { despiteFailure: false, idleResourceId: 1 });
    expect(
      (await store.entries(plug)).map((row) => [row.part, row.refused, row.delivered, row.onlyOff, row.effects]),
    ).toEqual([
      ['main', true, true, false, [{ state: 'on', value: false }]],
      ['second', true, true, false, [{ state: 'level', value: 40 }]],
      [
        'third',
        false,
        false,
        true,
        [
          { state: 'on', value: false },
          { state: 'level', value: null },
        ],
      ],
      ['fourth', false, true, false, [{ state: 'on', value: false }]],
      ['fifth', false, false, true, null],
    ]);
  });

  it('keeps only what was switched off by flows of a resource whose session ended although a device failed', async () => {
    await attempt('start');
    await store.add(entry('on', 'on', true, { attemptId: 'start', resourceId: 99 }));
    await finish('start');
    await store.add(entry('set', 'relay', false, { part: 'second', resourceId: 1 }));
    await store.add({ ...entry('on', 'on', true, { part: 'unknown', resourceId: 1 }), effects: null });
    await store.add(entry('on', 'on', true, { ...lamp }));
    await attempt('end');
    await store.add(entry('fan', 'fan', true, { attemptId: 'end' }));
    // The resource of the attempt counts, not the one the flow acted on.
    expect((await store.entries(plug)).map(({ resourceId }) => resourceId)).toEqual([1, 1, 1, 1]);
    await store.settleEnd('end', { despiteFailure: true, idleResourceId: 1 });
    // What was switched on is ended, not deleted: an older entry would count again.
    expect((await store.entries()).map(({ part, onlyOff, effects }) => [part, onlyOff, effects])).toEqual([
      ['main', true, [{ state: 'on', value: null }]],
      ['second', true, [{ state: 'relay', value: false }]],
      ['unknown', true, null],
      ['main', false, [{ state: 'on', value: true }]],
      // Its flow may have stopped before the step that switches this off again.
      ['main', true, [{ state: 'fan', value: null }]],
    ]);
  });

  it('keeps the setting and the last restore of a device apart from each other', async () => {
    expect(await store.interruption(plug)).toEqual({ mode: 'restore', lastRestore: null });
    const last = { at: '2026-01-01T00:00:00.000Z', results: [{ part: 'main', action: 'off', outcome: 'sent' }] };
    await store.saveLastRestore(plug, last);
    await store.saveMode(plug, 'off');
    expect(await store.interruption(plug)).toEqual({ mode: 'off', lastRestore: last });
    await store.saveLastRestore(plug, { ...last, results: [] });
    expect(await store.interruption(plug)).toEqual({ mode: 'off', lastRestore: { ...last, results: [] } });
  });

  it('marks, removes and forgets exactly what it is asked to', async () => {
    await store.add(entry('on', 'on', true, { delivered: false }));
    await store.add(entry('on', 'on', true, lamp));
    await store.saveMode(plug, 'none');
    await store.saveMode(lamp, 'none');
    expect(await store.devicesWithInterruption('acme')).toHaveLength(2);
    expect(await store.devicesWithInterruption('other')).toEqual([]);
    const [{ id }] = await store.entries(plug);
    await store.markDelivered([]);
    await store.markDelivered([id]);
    expect((await store.entries(plug))[0].delivered).toBe(true);
    await store.remove([]);
    await store.remove([id]);
    expect((await store.entries()).map(({ deviceId }) => deviceId)).toEqual(['lamp']);
    await store.forget(plug);
    expect([await store.interruption(plug), await store.interruption(lamp)].map(({ mode }) => mode)).toEqual([
      'restore',
      'none',
    ]);
    await store.forget(lamp);
    expect(await store.entries()).toEqual([]);
  });
});
