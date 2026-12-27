// Writes down what flows set on devices: the action, for each part, in the turn in which the device was told.
import type { DeviceAction, DeviceActionOutcome, DevicePart, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { DeviceRef } from '../model/node-config';
import {
  DESIRED_STATE_STORE,
  type DesiredStateStore,
  type NewDesiredState,
  type StateEffect,
} from './desired-state-store.port';
import { DeviceTurnsService } from './device-turns.service';
import { effectsOf, isRestorable, onlyOffOf } from './state-effects';

/** After this long a flow no longer waits for others: switching off must not depend on an action that never ends. */
const FLOW_TURN_MS = 60_000;

export type FlowActionScope = {
  /** The session start or end the run belongs to, also through "Send to flow". */
  attemptId: string | null;
  /** The node fails the flow when the device does. */
  failsFlow: boolean;
  /** The resource the run acts on: what its flows switched on counts no longer once its session ended without them. */
  resourceId: number | null;
  /** Somebody unlocked or opened a door. That is never done again, but it ends what was remembered. */
  opensDoor: boolean;
};

/** `isDone`: the device was told, so there is nothing to make up for. */
type WrittenListener = (device: DeviceRef, isDone: boolean) => void;

@Injectable()
export class DesiredStateLedger {
  private readonly logger = new Logger(DesiredStateLedger.name);
  private readonly listeners = new Set<WrittenListener>();

  constructor(
    @Inject(DESIRED_STATE_STORE) private readonly store: DesiredStateStore,
    private readonly turns: DeviceTurnsService,
  ) {}

  /** Tells that something was written down on this instance. */
  onWritten(listener: WrittenListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Tells the device in the turn of this flow action and remembers what came of it. `scope` null: remembers nothing. */
  async inTurn<T extends { outcome: DeviceActionOutcome }>(
    device: DeviceRef,
    part: DevicePart,
    action: DeviceAction,
    values: Record<string, DeviceValue>,
    scope: FlowActionScope | null,
    send: () => Promise<T>,
  ): Promise<T> {
    // Nothing is ever restored on this part: nobody to wait for.
    if (!part.actions.some(isRestorable)) return send();
    const release = await this.turns.take(device, part.key, isRestorable(action) ? 'set' : 'other', FLOW_TURN_MS);
    if (!release) this.logger.warn(`A flow did not wait any longer for its turn on the device ${device.deviceId}`);
    try {
      const result = await send();
      const effects = effectsOf(action, values, part.states);
      if (scope && effects.length > 0) {
        await this.write(
          { ...device, part: part.key, action: action.key, arguments: values, effects },
          result.outcome,
          scope,
        );
      }
      return result;
    } finally {
      await release?.().catch((error: unknown) =>
        this.logger.warn(`A turn on the device ${device.deviceId} could not be given back: ${String(error)}`),
      );
    }
  }

  /** The device could not even be looked up, so nobody knows yet what the action sets. */
  async unresolved(
    device: DeviceRef,
    parts: readonly string[],
    action: string,
    given: Readonly<Record<string, unknown>>,
    scope: FlowActionScope,
  ): Promise<void> {
    for (const part of parts) {
      await this.write({ ...device, part, action, arguments: { ...given }, effects: null }, 'unreachable', scope);
    }
  }

  /**
   * The step does not fit the device any more, so the device was told nothing. It only matters when something older is
   * remembered, which must not count once the session ended (`DesiredStateStore.settleEnd`).
   */
  async unfit(
    device: DeviceRef,
    part: string,
    action: { key: string; effects: StateEffect[] | null },
    given: Readonly<Record<string, unknown>>,
    scope: FlowActionScope,
  ): Promise<void> {
    if (scope.attemptId === null) return;
    try {
      if (!(await this.store.entries(device)).some((entry) => entry.part === part)) return;
    } catch (error) {
      this.logger.error(`What is remembered of the device ${device.deviceId} could not be read`, error);
      return;
    }
    await this.write(
      { ...device, part, action: action.key, arguments: { ...given }, effects: action.effects },
      'refused',
      scope,
    );
  }

  private async write(
    done: Pick<NewDesiredState, 'provider' | 'deviceId' | 'part' | 'action' | 'arguments' | 'effects'>,
    outcome: DeviceActionOutcome,
    { attemptId, failsFlow, resourceId, opensDoor }: FlowActionScope,
  ): Promise<void> {
    const refused = outcome === 'rejected' || outcome === 'refused';
    // Whether the session ends is known only later (`DesiredStateStore.settleEnd` and `settleFailedEnd`).
    if (refused && attemptId === null) return;
    const delivered = !refused && outcome !== 'unreachable';
    // A door that was not opened is as it was.
    if (opensDoor && !delivered) return;
    const onlyOff = outcome === 'unreachable' && failsFlow && attemptId === null;
    const set = onlyOff && done.effects ? onlyOffOf(done.effects) : done.effects;
    if (set?.length === 0) return;
    const effects = opensDoor && set ? set.map(({ state }) => ({ state, value: null })) : set;
    try {
      await this.store.add({ ...done, effects, onlyOff, refused, delivered, attemptId, resourceId });
    } catch (error) {
      // The device did what it was told; the flow goes on.
      this.logger.error(`What a flow set on the device ${done.deviceId} could not be remembered`, error);
      return;
    }
    const device = { provider: done.provider, deviceId: done.deviceId };
    for (const listener of [...this.listeners]) listener(device, delivered && attemptId === null);
  }
}
