import type {
  DesiredStateEntry,
  DesiredStateStore,
  DeviceInterruptionMode,
  DeviceInterruptionRecord,
  LastRestore,
  NewDesiredState,
} from '../desired-state/desired-state-store.port';
import type { DeviceTurnKind, DeviceTurnLock } from '../desired-state/device-turn-lock.port';
import { outdated } from '../desired-state/state-effects';
import type { DeviceRef } from '../model/node-config';

const keyOf = ({ provider, deviceId }: DeviceRef) => `${provider}/${deviceId}`;

/** What the database keeps, shared by every rig that gets the same one. */
export class InMemoryDesiredStateStore implements DesiredStateStore {
  rows: DesiredStateEntry[] = [];
  readonly interruptions = new Map<string, DeviceInterruptionRecord>();
  /** The session starts and ends that are under way. */
  readonly attempts = new Set<string>();
  private next = 1;

  async entries(device?: DeviceRef): Promise<DesiredStateEntry[]> {
    return this.rows.filter((row) => !device || keyOf(row) === keyOf(device)).map((row) => ({ ...row }));
  }

  async add(entry: NewDesiredState): Promise<void> {
    if (entry.attemptId !== null && !this.attempts.has(entry.attemptId)) return;
    this.rows.push({ ...entry, id: this.next++, createdAt: new Date() });
    const old = outdated(this.rows.filter((row) => keyOf(row) === keyOf(entry) && row.part === entry.part));
    await this.remove(old.map(({ id }) => id));
  }

  async markDelivered(ids: readonly number[]): Promise<void> {
    for (const row of this.rows) if (ids.includes(row.id)) row.delivered = true;
  }

  async remove(ids: readonly number[]): Promise<void> {
    this.rows = this.rows.filter(({ id }) => !ids.includes(id));
  }

  async forget(device: DeviceRef): Promise<void> {
    this.rows = this.rows.filter((row) => keyOf(row) !== keyOf(device));
    this.interruptions.delete(keyOf(device));
  }

  async undoAttempt(attemptId: string): Promise<void> {
    this.rows = this.rows.filter((row) => row.attemptId !== attemptId);
    this.attempts.delete(attemptId);
  }

  async keepRefused(attemptId: string): Promise<void> {
    for (const row of this.rows) {
      if (row.attemptId === attemptId && row.refused) Object.assign(row, { refused: false, delivered: false });
    }
  }

  /** The session started or ended: the attempt is deleted. */
  finishAttempt(attemptId: string): void {
    for (const row of this.rows) if (row.attemptId === attemptId) row.attemptId = null;
    this.attempts.delete(attemptId);
  }

  async interruption(device: DeviceRef): Promise<DeviceInterruptionRecord> {
    return this.interruptions.get(keyOf(device)) ?? { mode: 'restore', lastRestore: null };
  }

  async saveMode(device: DeviceRef, mode: DeviceInterruptionMode): Promise<void> {
    this.interruptions.set(keyOf(device), { ...(await this.interruption(device)), mode });
  }

  async saveLastRestore(device: DeviceRef, lastRestore: LastRestore): Promise<void> {
    this.interruptions.set(keyOf(device), { ...(await this.interruption(device)), lastRestore });
  }
}

/** One turn lock for every rig that shares it, as the database gives it to several API instances. */
export class InMemoryTurnLock implements DeviceTurnLock {
  private readonly held = new Map<string, DeviceTurnKind[]>();

  async tryTake(key: string, kind: DeviceTurnKind): Promise<(() => Promise<void>) | null> {
    const held = this.held.get(key) ?? [];
    const isFree = held.every((other) => ![other, kind].includes('restore') && [other, kind].includes('other'));
    if (!isFree) return null;
    held.push(kind);
    this.held.set(key, held);
    return async () => void held.splice(held.indexOf(kind), 1);
  }
}
