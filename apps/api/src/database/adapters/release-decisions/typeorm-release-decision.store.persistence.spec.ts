import { ReleaseDecisionCounter, Resource, User } from '@attraccess/database-entities';
import { ReleaseOutcome, ResourceType, type ReleaseDecision } from '@attraccess/application-models';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmReleaseDecisionStore } from './typeorm-release-decision.store';

describe('TypeOrmReleaseDecisionStore on real PostgreSQL', () => {
  let source: DataSource;
  let store: TypeOrmReleaseDecisionStore;
  let resourceId: number;
  let userId: number;

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmReleaseDecisionStore(source.getRepository(ReleaseDecisionCounter));
    resourceId = (await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine })).id;
    userId = (await source.getRepository(User).save({ username: 'u', email: 'u@example.test' })).id;
  });

  afterEach(() => closeTestDataSource(source));

  const decision = (changes: Partial<ReleaseDecision> = {}): ReleaseDecision => ({
    resourceId,
    outcome: ReleaseOutcome.DENIED,
    reason: 'in_use',
    userId,
    origin: 'web',
    at: new Date('2026-01-01T10:00:00Z'),
    ...changes,
  });

  it('loses no decision when instances count at once, and keeps the newest user and time', async () => {
    const other = new TypeOrmReleaseDecisionStore(source.getRepository(ReleaseDecisionCounter));
    await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? store : other).increment(decision())));
    await store.increment(decision({ at: new Date('2026-02-01T00:00:00Z'), userId: null }));
    // A late write of an older decision changes neither.
    await store.increment(decision({ at: new Date('2025-01-01T00:00:00Z') }));
    expect(await store.list([resourceId])).toEqual([
      {
        resourceId,
        outcome: 'denied',
        reason: 'in_use',
        count: 42,
        lastAt: new Date('2026-02-01T00:00:00Z'),
        lastUserId: null,
      },
    ]);
  });

  it('totals per outcome over existing resources and deletes a resource counters', async () => {
    await store.increment(decision({ outcome: ReleaseOutcome.GRANTED, reason: null }));
    await store.increment(decision());
    await store.increment(decision({ reason: 'maintenance' }));
    expect(await store.totals()).toEqual({ granted: 1, denied: 2 });
    expect((await store.list([resourceId])).find((row) => row.outcome === 'granted')?.reason).toBeNull();
    await store.deleteForResource(resourceId);
    expect(await store.list()).toEqual([]);
  });

  it('counts nothing for a deleted or unknown resource', async () => {
    await source.getRepository(Resource).softDelete(resourceId);
    expect(await store.increment(decision())).toBe(false);
    expect(await store.increment(decision({ resourceId: 999_999 }))).toBe(false);
    expect(await store.list()).toEqual([]);
  });
});
