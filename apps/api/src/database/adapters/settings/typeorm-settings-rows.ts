import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Setting, User } from '@attraccess/database-entities';
import { EntityManager, Repository } from 'typeorm';
import {
  LockedSettingsRows,
  SettingsLock,
  SettingsReadContext,
  SettingsRows,
  SetupAccountStats,
} from '../../../settings/settings-rows.port';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import { TransactionHandles } from '../common/transaction-handles';
import { SETTINGS_LOCK } from '../resources/resource-locks';
import { isSetupCompleted } from './setup-state';

@Injectable()
export class TypeOrmSettingsRows implements SettingsRows {
  constructor(
    @InjectRepository(Setting) private readonly settings: Repository<Setting>,
    private readonly handles: TransactionHandles,
    @Optional() @Inject(UNIT_OF_WORK) private readonly unitOfWork?: ScopedUnitOfWork<EntityManager>,
  ) {}

  /**
   * For tests and the startup reads that bring their own database: no unit of work, so only reads without a
   * transaction scope work, and `withLock` throws.
   */
  static forRepository(settings: Repository<Setting>): TypeOrmSettingsRows {
    return new TypeOrmSettingsRows(settings, new TransactionHandles(undefined as never));
  }

  async withLock<T>(lock: SettingsLock, work: (rows: LockedSettingsRows) => Promise<T>): Promise<T> {
    const unitOfWork = this.unitOfWork;
    if (!unitOfWork) throw new Error('Locked settings writes need a unit of work');
    return unitOfWork.run(async (scope) => {
      // Every statement below runs on the transaction's own connection, the one that holds the lock.
      const manager = unitOfWork.handleOf(scope);
      await manager.query('SELECT pg_advisory_xact_lock($1)', [SETTINGS_LOCK[lock]]);
      const settings = manager.getRepository(Setting);
      return work({
        findValue: async (parent, key) => (await settings.findOneBy({ parent, key }))?.value ?? null,
        upsertValue: (parent, key, value) => upsert(settings, parent, key, value),
        remove: async (parent, key) => void (await settings.delete({ parent, key })),
      });
    });
  }

  async findValue(parent: string, key: string, context?: SettingsReadContext): Promise<string | null> {
    const manager = this.handles.managerOf(context);
    const repository = manager ? manager.getRepository(Setting) : this.settings;
    const row = await repository.findOneBy({ parent, key });
    return row?.value ?? null;
  }

  async upsertValue(parent: string, key: string, value: string): Promise<void> {
    await upsert(this.settings, parent, key, value);
  }

  async remove(parent: string, key: string): Promise<void> {
    await this.settings.delete({ parent, key });
  }
}

async function upsert(settings: Repository<Setting>, parent: string, key: string, value: string): Promise<void> {
  const existing = await settings.findOneBy({ parent, key });
  if (existing) {
    await settings.update(existing.id, { value });
  } else {
    await settings.insert({ parent, key, value });
  }
}

@Injectable()
export class TypeOrmSetupAccountStats implements SetupAccountStats {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  countAccounts(): Promise<number> {
    return this.users.count();
  }

  countVerifiedAccounts(): Promise<number> {
    return this.users.count({ where: { isEmailVerified: true } });
  }

  isSetupCompleted(): Promise<boolean> {
    return isSetupCompleted(this.users.manager);
  }
}
