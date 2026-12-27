import { createHash } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Client } from 'pg';
import type { DeviceTurnKind, DeviceTurnLock } from '../../../devices/desired-state/device-turn-lock.port';
import { parsePostgresConfig, sslOption } from '../../postgres/postgres-config';

/** Restores alone, every flow action beside other flow actions. The second key is made from the device's part. */
const DEVICE_TURN_GATE_NAMESPACE = 584_588;
/** The flow actions that set a state, among each other. */
const DEVICE_TURN_SET_NAMESPACE = 584_589;

const ANSWER_WITHIN_MS = 5_000;

type Step = { namespace: number; shared: boolean };

const STEPS: Record<DeviceTurnKind, readonly Step[]> = {
  restore: [{ namespace: DEVICE_TURN_GATE_NAMESPACE, shared: false }],
  set: [
    { namespace: DEVICE_TURN_GATE_NAMESPACE, shared: true },
    { namespace: DEVICE_TURN_SET_NAMESPACE, shared: false },
  ],
  other: [{ namespace: DEVICE_TURN_GATE_NAMESPACE, shared: true }],
};

/**
 * Session advisory locks, all of them on one connection of their own: a turn lasts as long as the device takes to
 * answer, which would be too long for a transaction or a connection of the pool. Within this instance the turns are
 * queued before they come here. When the connection ends, so do its locks.
 */
@Injectable()
export class PostgresDeviceTurnLock implements DeviceTurnLock, OnModuleDestroy {
  private client: Promise<Client> | null = null;
  private readonly ends = new WeakMap<Client, () => void>();
  private closed = false;

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    const client = await this.client?.catch(() => null);
    this.client = null;
    await client?.end().catch(() => undefined);
  }

  async tryTake(name: string, kind: DeviceTurnKind): Promise<(() => Promise<void>) | null> {
    const client = await this.connected();
    const key = createHash('sha256').update(name).digest().readInt32BE(0);
    const taken: Step[] = [];
    const release = async () => {
      for (const { namespace, shared } of taken.splice(0).reverse()) {
        // The locks of a connection that ended are free already.
        await client
          .query(`SELECT pg_advisory_unlock${shared ? '_shared' : ''}($1, $2)`, [namespace, key])
          .catch(() => this.drop(client));
      }
    };
    try {
      for (const step of STEPS[kind]) {
        const { rows } = await client.query<{ locked: boolean }>(
          `SELECT pg_try_advisory_lock${step.shared ? '_shared' : ''}($1, $2) AS locked`,
          [step.namespace, key],
        );
        if (!rows[0].locked) {
          await release();
          return null;
        }
        taken.push(step);
      }
      return release;
    } catch (error) {
      this.drop(client);
      throw error;
    }
  }

  private connected(): Promise<Client> {
    if (this.closed) return Promise.reject(new Error('Attraccess is stopping.'));
    if (this.client) return this.client;
    const { url, ssl } = parsePostgresConfig();
    const client = new Client({
      connectionString: url,
      ssl: sslOption(ssl),
      application_name: 'attraccess-device-turns',
      keepAlive: true,
      // It is idle for hours: without this a firewall drops it unnoticed, and the next flow waits for an answer.
      keepAliveInitialDelayMillis: 30_000,
      connectionTimeoutMillis: ANSWER_WITHIN_MS,
      query_timeout: ANSWER_WITHIN_MS,
    });
    const connection = client.connect().then(() => client);
    this.client = connection;
    const lost = () => {
      if (this.client === connection) this.client = null;
    };
    this.ends.set(client, lost);
    client.on('error', lost);
    client.on('end', lost);
    connection.catch(lost);
    return connection;
  }

  /** A connection that did not answer may hold locks nobody gives back: ending it frees them. */
  private drop(client: Client): void {
    this.ends.get(client)?.();
    void client.end().catch(() => undefined);
  }
}
