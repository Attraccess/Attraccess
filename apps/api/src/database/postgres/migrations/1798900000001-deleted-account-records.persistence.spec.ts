import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import {
  expectPersonalRecordsRemoved,
  KEPT_TABLES,
  REMOVED_TABLES,
  rowsOf,
  seedPersonalRecords,
} from '../../adapters/users/personal-records.test-fixture';
import { DeletedAccountRecords1798900000001 } from './1798900000001-deleted-account-records';

jest.setTimeout(60_000);

describe('DeletedAccountRecords1798900000001 (persistence)', () => {
  const tables = [...REMOVED_TABLES, ...KEPT_TABLES, 'form_image', 'project_invitations', 'user'];
  // Tables created after this migration: no account that was deleted earlier can have rows in them.
  const cleanedThen = REMOVED_TABLES.filter((table) => table !== 'statistics_saved_view');
  let source: DataSource;
  let warn: jest.SpyInstance;

  beforeEach(async () => {
    source = await createTestDataSource();
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    warn.mockRestore();
    await closeTestDataSource(source);
  });

  const up = async () => {
    const runner = source.createQueryRunner();
    try {
      await new DeletedAccountRecords1798900000001().up(runner);
    } finally {
      await runner.release();
    }
  };

  it('applies the rules of an account deletion to accounts deleted earlier, next to active ones', async () => {
    const people = await seedPersonalRecords(source);
    await source.query(`UPDATE "user" SET "deletedAt" = now() WHERE "id" = $1`, [people.leaver.id]);
    const before = await rowsOf(source, tables);

    await up();

    await expectPersonalRecordsRemoved(source, people, before, cleanedThen);
    expect((await rowsOf(source, ['user'])).user).toEqual(before.user);
    const message = String(warn.mock.calls[0][0]);
    expect(message).toContain(`user ids ${people.leaver.id})`);
    expect(message).toContain('nfc_card: 1');
    expect(message).not.toContain('04aa01');

    // A second run finds nothing more to do.
    warn.mockClear();
    const cleaned = await rowsOf(source, tables);
    await up();
    expect(await rowsOf(source, tables)).toEqual(cleaned);
    expect(warn).not.toHaveBeenCalled();
  });

  it('changes nothing while every account is active or only disabled', async () => {
    const people = await seedPersonalRecords(source);
    await source.query(`UPDATE "user" SET "isDisabled" = true WHERE "id" = $1`, [people.leaver.id]);
    const before = await rowsOf(source, tables);

    await up();

    expect(await rowsOf(source, tables)).toEqual(before);
    expect(warn).not.toHaveBeenCalled();
  });
});
