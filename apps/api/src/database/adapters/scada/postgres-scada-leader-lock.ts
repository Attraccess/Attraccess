import { Injectable } from '@nestjs/common';
import { parsePostgresConfig } from '../../postgres/postgres-config';
import { tryAdvisoryLock } from '../../postgres/postgres-advisory-lock';
import type { ScadaLeaderLease, ScadaLeaderLock } from '../../../scada/feed/scada-leader-lock.port';

/** The first key of the two-key advisory locks of SCADA feeds; the second is the MQTT server id. */
export const SCADA_LEADER_LOCK_NAMESPACE = 584_586;

/** A session advisory lock on a connection of its own: it ends with that connection, whatever ends it. */
@Injectable()
export class PostgresScadaLeaderLock implements ScadaLeaderLock {
  tryAcquire(mqttServerId: number, onLost: () => void): Promise<ScadaLeaderLease | null> {
    return tryAdvisoryLock(parsePostgresConfig(), [SCADA_LEADER_LOCK_NAMESPACE, mqttServerId], onLost);
  }
}
