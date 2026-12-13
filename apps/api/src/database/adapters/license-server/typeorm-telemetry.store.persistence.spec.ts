import { Attractap, NFCCard, Resource, ResourceGroup, ResourceUsage, User } from '@attraccess/database-entities';
import { ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmTelemetryStore } from './typeorm-telemetry.store';

jest.setTimeout(60_000);

/** The telemetry counts against the real schema: the UTC-day window, the session filters and the generated minutes. */
describe('TypeOrmTelemetryStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmTelemetryStore;
  const at = (iso: string) => new Date(`2026-09-${iso}Z`);
  const dayStart = at('14T00:00:00.000');
  const dayEnd = at('15T00:00:00.000');

  const usage = (resourceId: number, userId: number, start: string, end: string | null, extra = {}) =>
    ({
      resourceId,
      userId,
      usageAction: ResourceUsageAction.Usage,
      isFinalized: true,
      startTime: at(start),
      endTime: end ? at(end) : null,
      ...extra,
    }) as ResourceUsage;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmTelemetryStore(
      source.getRepository(User),
      source.getRepository(Resource),
      source.getRepository(Attractap),
      source.getRepository(ResourceGroup),
      source.getRepository(ResourceUsage),
      source.getRepository(NFCCard),
    );
    await source.getRepository(User).save([
      { username: 'alice', email: 'alice@example.test' },
      { username: 'bob', email: 'bob@example.test' },
      { username: 'carol', email: 'carol@example.test' },
    ]);
    await source.getRepository(Resource).save([
      { name: 'Laser', type: ResourceType.Machine },
      { name: 'Lathe', type: ResourceType.Machine },
      { name: 'Mill', type: ResourceType.Machine },
    ]);
    await source.getRepository(Attractap).save([{ name: 'Door' }, { name: 'Workshop' }]);
    await source.getRepository(ResourceGroup).save({ name: 'Wood' });
  });

  afterEach(() => closeTestDataSource(source));

  it('counts the current sizes', async () => {
    await expect(store.readFacts(dayStart, dayEnd)).resolves.toEqual({
      users: 3,
      resources: 3,
      readers: 2,
      groups: 1,
      usageSessions: 0,
      usageMinutes: 0,
      cardSignIns: 0,
      activeUsers: 0,
    });
  });

  it('sums the usage sessions started in the UTC day, without counting an open one as minutes', async () => {
    const usages = source.getRepository(ResourceUsage);
    await usages.save([
      // the last moment before the day, and the first moment after it
      usage(1, 1, '13T23:59:59.999', '14T02:00:00'),
      usage(2, 3, '15T00:00:00.000', '15T01:00:00'),
      // the first moment of the day counts: 60 minutes
      usage(1, 1, '14T00:00:00.000', '14T01:00:00'),
      // the same user again: one more session, still one active user (30 minutes)
      usage(2, 1, '14T10:00:00', '14T10:30:00'),
      // other actions and lifecycle reservations are no usage sessions
      usage(2, 2, '14T09:00:00', '14T09:01:00', { usageAction: ResourceUsageAction.DoorUnlock }),
      usage(3, 1, '14T08:00:00', null, { isFinalized: false, lifecyclePending: true }),
      // open: a session and an active user, but no duration yet (usageInMinutes is -1)
      usage(3, 3, '14T20:00:00', null),
    ]);
    // 45 minutes, then a project switch continues the same session for 15 more
    const first = await usages.save(usage(1, 2, '14T12:00:00', '14T12:45:00'));
    await usages.save(usage(1, 2, '14T12:45:00', '14T13:00:00', { previousUsageId: first.id }));

    const facts = await store.readFacts(dayStart, dayEnd);

    expect(facts).toMatchObject({ usageSessions: 4, usageMinutes: 150, activeUsers: 3 });
  });

  it('counts the cards last seen in the UTC day', async () => {
    const card = (uid: string, lastSeen: string) => ({ uid, user: { id: 1 } as User, lastSeen: at(lastSeen) });
    await source
      .getRepository(NFCCard)
      .save([
        card('01', '13T23:59:59.999'),
        card('02', '14T00:00:00.000'),
        card('03', '14T23:59:59.999'),
        card('04', '15T00:00:00.000'),
      ]);

    expect((await store.readFacts(dayStart, dayEnd)).cardSignIns).toBe(2);
  });
});
