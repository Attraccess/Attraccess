import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { DeviceEvaluationLease, DeviceEvaluationLock } from '../../../devices/device-evaluation-lock.port';
import { tryAdvisoryLock } from '../../postgres/postgres-advisory-lock';
import { parsePostgresConfig } from '../../postgres/postgres-config';

/** The first key of the two-key advisory locks of device providers; the second is made from the provider's name. */
export const DEVICE_EVALUATION_LOCK_NAMESPACE = 584_587;

/** A session advisory lock on a connection of its own: it ends with that connection, whatever ends it. */
@Injectable()
export class PostgresDeviceEvaluationLock implements DeviceEvaluationLock {
  tryAcquire(provider: string, onLost: () => void): Promise<DeviceEvaluationLease | null> {
    const key = createHash('sha256').update(provider).digest().readInt32BE(0);
    return tryAdvisoryLock(parsePostgresConfig(), [DEVICE_EVALUATION_LOCK_NAMESPACE, key], onLost);
  }
}
