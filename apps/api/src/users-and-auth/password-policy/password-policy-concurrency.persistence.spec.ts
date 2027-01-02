import type { DataSource } from 'typeorm';
import { BadRequestException } from '@nestjs/common';
import { PasswordHistory, PasswordPolicy, PasswordPolicyOverride } from '@attraccess/database-entities';
import { PasswordPolicyRole } from '@attraccess/application-models';
import { PostgresDatabaseFixture } from '../../database/adapters/postgres-database.test-fixture';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import { TypeOrmPasswordPolicyStore } from '../../database/adapters/auth/typeorm-password-policy.store';
import { type AuditContext, PasswordPolicyService } from './password-policy.service';

jest.setTimeout(60_000);

const actor = { actorId: 1, authenticationMethod: 'session' } as AuditContext;

/** The service on a connection pool of its own; `record` runs inside the transaction, after the change was written. */
function serviceOn(source: DataSource, record: () => Promise<unknown> = async () => undefined) {
  const unitOfWork = unitOfWorkFor(source);
  const store = new TypeOrmPasswordPolicyStore(
    source.getRepository(PasswordPolicy),
    source.getRepository(PasswordPolicyOverride),
    source.getRepository(PasswordHistory),
    unitOfWork,
  );
  const unused = {} as never;
  return new PasswordPolicyService(store, unused, unitOfWork, unused, unused, unused, { record } as never);
}

describe('overlapping password policy changes on a real PostgreSQL database', () => {
  let fixture: PostgresDatabaseFixture;
  let first: DataSource;
  let second: DataSource;
  let observer: DataSource;

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    [first, second, observer] = [await fixture.open(), await fixture.open(), await fixture.open()];
  });
  afterAll(() => fixture.close());
  beforeEach(async () => {
    await observer.query('DELETE FROM "password_policy_override"');
    await observer.query('DELETE FROM "password_policy"');
    await serviceOn(first).ensureSeed();
  });

  /** Starts `later` while the transaction of `earlier` has written but not committed, then lets both finish. */
  async function overlap(
    earlier: (service: PasswordPolicyService) => Promise<unknown>,
    later: (service: PasswordPolicyService) => Promise<unknown>,
  ) {
    let written: () => void;
    let commit: () => void;
    const hasWritten = new Promise<void>((resolve) => (written = resolve));
    const mayCommit = new Promise<void>((resolve) => (commit = resolve));
    const earlierRun = earlier(
      serviceOn(first, async () => {
        written();
        await mayCommit;
      }),
    );
    await Promise.race([hasWritten, earlierRun]);

    let settled = false;
    const laterRun = Promise.allSettled([later(serviceOn(second))]).then(([result]) => {
      settled = true;
      return result;
    });
    // Until the later change waits for the earlier one, or got past it.
    while (!settled) {
      const [{ waiting }] = await observer.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (waiting > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    commit();
    return Promise.all([Promise.allSettled([earlierRun]).then(([result]) => result), laterRun]);
  }

  const raiseAdminMinimum = (service: PasswordPolicyService) =>
    service.upsertOverride(PasswordPolicyRole.ADMIN, { minLength: 24 }, actor);
  const lowerGlobalMaximum = (service: PasswordPolicyService) => service.updatePolicy({ maxLength: 20 }, actor);

  it.each([
    ['the override first', raiseAdminMinimum, lowerGlobalMaximum],
    ['the global rule first', lowerGlobalMaximum, raiseAdminMinimum],
  ])('checks the later change against the committed earlier one (%s)', async (_name, earlier, later) => {
    const [earlierResult, laterResult] = await overlap(earlier, later);

    expect(earlierResult.status).toBe('fulfilled');
    expect(laterResult).toMatchObject({ status: 'rejected', reason: expect.any(BadRequestException) });
    const effective = await serviceOn(observer).getEffectivePolicy(PasswordPolicyRole.ADMIN);
    expect(effective.minLength).toBeLessThanOrEqual(effective.maxLength);
  });

  it('keeps both of two overlapping changes that fit together', async () => {
    const results = await overlap(
      (service) => service.updatePolicy({ minLength: 14 }, actor),
      (service) => service.updatePolicy({ maxLength: 64 }, actor),
    );

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await serviceOn(observer).getPolicy()).toMatchObject({ minLength: 14, maxLength: 64 });
  });

  it.each([
    ['an existing', { historySize: 1 }],
    ['a new', undefined],
  ])('keeps both rules of two overlapping changes of %s override', async (_name, existing) => {
    if (existing) await serviceOn(first).upsertOverride(PasswordPolicyRole.ADMIN, existing);
    const results = await overlap(
      (service) => service.upsertOverride(PasswordPolicyRole.ADMIN, { minLength: 14 }, actor),
      (service) => service.upsertOverride(PasswordPolicyRole.ADMIN, { requireDigit: true }, actor),
    );

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await serviceOn(observer).getOverride(PasswordPolicyRole.ADMIN)).toMatchObject({
      ...existing,
      minLength: 14,
      requireDigit: true,
    });
  });

  it('stores a change of an override that is being removed at the same time', async () => {
    await serviceOn(first).upsertOverride(PasswordPolicyRole.ADMIN, { historySize: 1 });
    const results = await overlap(
      (service) => service.deleteOverride(PasswordPolicyRole.ADMIN, actor),
      (service) => service.upsertOverride(PasswordPolicyRole.ADMIN, { minLength: 14 }, actor),
    );

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await serviceOn(observer).getOverride(PasswordPolicyRole.ADMIN)).toMatchObject({
      historySize: null,
      minLength: 14,
    });
  });
});
