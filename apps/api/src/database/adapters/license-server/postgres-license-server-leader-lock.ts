import { Injectable } from '@nestjs/common';
import { parsePostgresConfig } from '../../postgres/postgres-config';
import { tryAdvisoryLock } from '../../postgres/postgres-advisory-lock';
import type {
  LicenseServerLeaderLease,
  LicenseServerLeaderLock,
} from '../../../license-server/license-server-leader-lock.port';

/**
 * The two keys of the advisory lock of the license server connection (see the registry in `resource-locks.ts`).
 * `tryAdvisoryLock` takes a namespace and a key; there is one leader per cluster, so the second key is fixed at 1.
 */
export const LICENSE_SERVER_LEADER_LOCK_KEY: [number, number] = [584_587, 1];

/** A session advisory lock on a connection of its own: it ends with that connection, whatever ends it. */
@Injectable()
export class PostgresLicenseServerLeaderLock implements LicenseServerLeaderLock {
  tryAcquire(onLost: () => void): Promise<LicenseServerLeaderLease | null> {
    return tryAdvisoryLock(parsePostgresConfig(), LICENSE_SERVER_LEADER_LOCK_KEY, onLost);
  }
}
