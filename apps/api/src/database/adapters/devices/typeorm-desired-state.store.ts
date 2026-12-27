import { DeviceDesiredState, DeviceInterruption } from '@attraccess/database-entities';
import { Inject, Injectable } from '@nestjs/common';
import { In, IsNull } from 'typeorm';
import type {
  DesiredStateEntry,
  DesiredStateStore,
  DeviceInterruptionMode,
  DeviceInterruptionRecord,
  LastRestore,
  NewDesiredState,
} from '../../../devices/desired-state/desired-state-store.port';
import { endedButOff, onlyOffOf, outdated } from '../../../devices/desired-state/state-effects';
import type { DeviceRef } from '../../../devices/model/node-config';
import type { TransactionContext } from '../../transaction-context';
import { UNIT_OF_WORK, type UnitOfWork } from '../../unit-of-work';
import { EntityManagerResolver } from '../entity-manager-resolver';

@Injectable()
export class TypeOrmDesiredStateStore implements DesiredStateStore {
  constructor(
    private readonly managers: EntityManagerResolver,
    @Inject(UNIT_OF_WORK) private readonly unitOfWork: UnitOfWork,
  ) {}

  private states(context?: TransactionContext) {
    return this.managers.resolve(context).getRepository(DeviceDesiredState);
  }

  private interruptions() {
    return this.managers.resolve().getRepository(DeviceInterruption);
  }

  entries(device?: DeviceRef): Promise<DesiredStateEntry[]> {
    const where = device && { provider: device.provider, deviceId: device.deviceId };
    return this.states().find({ where, order: { id: 'ASC' } });
  }

  async add(entry: NewDesiredState): Promise<void> {
    await this.unitOfWork.run(async (scope) => {
      let { resourceId } = entry;
      const states = this.states(scope);
      if (entry.attemptId !== null) {
        // The attempt cannot be undone or finished before this is written; one that is gone was undone.
        const held: { resourceId: number }[] = await states.query(
          `SELECT "resourceId" FROM "resource_usage_lifecycle_attempt" WHERE "id" = $1 FOR KEY SHARE`,
          [entry.attemptId],
        );
        if (held.length === 0) return;
        ({ resourceId } = held[0]);
      }
      const { provider, deviceId, part } = entry;
      await states.insert({ ...entry, resourceId } as Parameters<typeof states.insert>[0]);
      const known: DesiredStateEntry[] = await states.find({
        where: { provider, deviceId, part },
        order: { id: 'ASC' },
      });
      const replaced = outdated(known).map(({ id }) => id);
      if (replaced.length > 0) await states.delete({ id: In(replaced) });
    });
  }

  async markDelivered(ids: readonly number[]): Promise<void> {
    if (ids.length > 0) await this.states().update({ id: In([...ids]) }, { delivered: true });
  }

  async remove(ids: readonly number[]): Promise<void> {
    if (ids.length > 0) await this.states().delete({ id: In([...ids]) });
  }

  async forget({ provider, deviceId }: DeviceRef): Promise<void> {
    await this.states().delete({ provider, deviceId });
    await this.interruptions().delete({ provider, deviceId });
  }

  async undoAttempt(attemptId: string, context?: TransactionContext): Promise<void> {
    await this.states(context).delete({ attemptId });
  }

  async settleEnd(attemptId: string, context?: TransactionContext): Promise<void> {
    const states = this.states(context);
    for (const { id, effects } of await states.find({ where: { attemptId, refused: true } })) {
      const off = effects && onlyOffOf(effects);
      if (off?.length === 0) continue;
      const left = { refused: false, delivered: false, onlyOff: true, ...(off && { effects: off }) };
      await states.update({ id }, left);
    }
  }

  async settleFailedEnd(attemptId: string, idleResourceId: number | null, context?: TransactionContext): Promise<void> {
    const states = this.states(context);
    await states.update({ attemptId, refused: true }, { refused: false, delivered: false });
    if (idleResourceId === null) return;
    for (const { id, effects } of await states.find({ where: { resourceId: idleResourceId, attemptId: IsNull() } })) {
      const left = { onlyOff: true, effects: effects && endedButOff(effects) };
      await states.update({ id }, left as Parameters<typeof states.update>[1]);
    }
  }

  async devicesWithInterruption(provider: string): Promise<DeviceRef[]> {
    const rows = await this.interruptions().find({ where: { provider } });
    return rows.map(({ deviceId }) => ({ provider, deviceId }));
  }

  async interruption({ provider, deviceId }: DeviceRef): Promise<DeviceInterruptionRecord> {
    const row = await this.interruptions().findOne({ where: { provider, deviceId } });
    return { mode: row?.mode ?? 'restore', lastRestore: row?.lastRestore ?? null };
  }

  async saveMode({ provider, deviceId }: DeviceRef, mode: DeviceInterruptionMode): Promise<void> {
    await this.interruptions().upsert({ provider, deviceId, mode }, ['provider', 'deviceId']);
  }

  async saveLastRestore({ provider, deviceId }: DeviceRef, lastRestore: LastRestore): Promise<void> {
    await this.interruptions().upsert({ provider, deviceId, lastRestore }, ['provider', 'deviceId']);
  }
}
