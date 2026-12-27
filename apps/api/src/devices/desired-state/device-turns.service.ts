// Who may tell one part of a device something now. Restores and the flow actions that set a state run one after the
// other, in this instance and among all of them, so a restore can never undo a newer flow action.
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DeviceRef } from '../model/node-config';
import { DEVICE_TURN_LOCK, type DeviceTurnKind, type DeviceTurnLock } from './device-turn-lock.port';

const ASK_AGAIN_MS = 100;

type Turn = { kind: DeviceTurnKind; start: () => void; started: boolean };

const canRunBeside = (a: DeviceTurnKind, b: DeviceTurnKind) =>
  a !== 'restore' && b !== 'restore' && (a === 'other' || b === 'other');

@Injectable()
export class DeviceTurnsService {
  private readonly logger = new Logger(DeviceTurnsService.name);
  private readonly turns = new Map<string, Turn[]>();

  constructor(@Inject(DEVICE_TURN_LOCK) private readonly lock: DeviceTurnLock) {}

  /**
   * Waits for the turn and returns what gives it back. Null: it was not free in time. The database not answering is no
   * reason to keep a flow from switching something off: it then only waits for this instance.
   */
  async take(
    { provider, deviceId }: DeviceRef,
    part: string,
    kind: DeviceTurnKind,
    limitMs: number,
  ): Promise<(() => Promise<void>) | null> {
    const key = JSON.stringify([provider, deviceId, part]);
    const deadline = Date.now() + limitMs;
    const leave = await this.queue(key, kind, limitMs);
    if (!leave) return null;
    try {
      for (;;) {
        const release = await this.lock.tryTake(key, kind);
        if (release) {
          return async () => {
            try {
              await release();
            } finally {
              leave();
            }
          };
        }
        if (Date.now() >= deadline) break;
        await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS));
      }
    } catch (error) {
      this.logger.warn(`Other instances could not be asked about the device ${deviceId}: ${String(error)}`);
      if (kind !== 'restore') return async () => leave();
    }
    leave();
    return null;
  }

  private queue(key: string, kind: DeviceTurnKind, limitMs: number): Promise<(() => void) | null> {
    const turns = this.turns.get(key) ?? [];
    this.turns.set(key, turns);
    return new Promise((resolve) => {
      const leave = () => {
        const index = turns.indexOf(turn);
        if (index >= 0) turns.splice(index, 1);
        if (turns.length === 0 && this.turns.get(key) === turns) this.turns.delete(key);
        else this.startNext(turns);
      };
      const timer = setTimeout(() => {
        if (turn.started) return;
        leave();
        resolve(null);
      }, limitMs);
      const turn: Turn = {
        kind,
        started: false,
        start: () => {
          turn.started = true;
          clearTimeout(timer);
          resolve(leave);
        },
      };
      turns.push(turn);
      this.startNext(turns);
    });
  }

  /** In the order they came, but flows first: a restore that has not started waits for all of them. */
  private startNext(turns: Turn[]): void {
    const flowsFirst = [...turns].sort((a, b) => Number(a.kind === 'restore') - Number(b.kind === 'restore'));
    for (const [index, turn] of flowsFirst.entries()) {
      if (turn.started) continue;
      const before = flowsFirst.filter((other, at) => other !== turn && (other.started || at < index));
      if (before.every((other) => canRunBeside(turn.kind, other.kind))) turn.start();
    }
  }
}
