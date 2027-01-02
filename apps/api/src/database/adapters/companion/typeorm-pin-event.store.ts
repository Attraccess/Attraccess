import { CompanionPinEvent } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { LessThan, MoreThan } from 'typeorm';
import type { PinEventLimits, PinEventResult, PinEventStore } from '../../../companion/pin/pin-event-store.port';
import type { TransactionScope } from '../../unit-of-work';
import { TransactionContextResolver } from '../transaction-context';

/** See `resource-locks.ts` for every advisory lock in use. */
const PIN_EVENT_LOCK = 584_801;
const HOUR_MS = 60 * 60 * 1000;

@Injectable()
export class TypeOrmPinEventStore implements PinEventStore {
  constructor(private readonly transactions: TransactionContextResolver) {}

  recordOnce(
    { operationId, deviceId }: { operationId: string; deviceId: number },
    limits: PinEventLimits,
    record: (scope: TransactionScope) => Promise<void>,
  ): Promise<PinEventResult> {
    return this.transactions.run(undefined, async (manager, scope) => {
      // One event of a device after the other, so that the limit counts right.
      await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [PIN_EVENT_LOCK, deviceId]);
      const events = manager.getRepository(CompanionPinEvent);
      const known = await events.findOneBy({ operationId });
      if (known) return known.deviceId === deviceId ? 'known' : 'foreign';
      const now = Date.now();
      const recordedAt = MoreThan(new Date(now - HOUR_MS));
      if ((await events.countBy({ deviceId, recordedAt })) >= limits.perDevice) return 'over_limit';
      // Not exact when several devices report at once, which does not matter for this limit.
      if ((await events.countBy({ recordedAt })) >= limits.total) return 'over_limit';
      const { raw } = await events
        .createQueryBuilder()
        .insert()
        .values({ operationId, deviceId, recordedAt: new Date(now) })
        .orIgnore()
        .returning('"operationId"')
        .execute();
      // Another device sent the same ID at the same time.
      if (!raw.length) return 'foreign';
      await record(scope);
      return 'new';
    });
  }

  async forgetBefore(time: Date): Promise<number> {
    const { affected } = await this.transactions
      .manager()
      .getRepository(CompanionPinEvent)
      .delete({ recordedAt: LessThan(time) });
    return affected ?? 0;
  }
}
