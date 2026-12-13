// The Matter wait for state node: continues once a value meets a condition, at once when it already does. A wait lives in
// memory: stopping the plugin ends it with an error, and a restart does not resume it (like the core Wait node).
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { meets, type WaitCondition } from './condition';
import type { DeviceModel } from './device-model';
import { MatterDeviceWatchService, type DeviceUpdate } from './device-watch.service';
import { stateOutput, type WaitOutcome, type WaitOutput } from './output';
import { unavailable, type Reading } from './reading';
import { targetOf, waitConditionOf, waitSecondsOf, type Config, type Target } from './state-config';

export const WAIT_CANCELLED = 'The wait for a Matter device was cancelled: the Matter plugin stopped.';

@Injectable()
export class MatterStateWaitService implements OnModuleDestroy {
  private readonly cancels = new Set<() => void>();
  private stopped = false;

  constructor(@Inject(MatterDeviceWatchService) private readonly devices: MatterDeviceWatchService) {}

  onModuleDestroy(): void {
    this.stopped = true;
    for (const cancel of [...this.cancels]) cancel();
  }

  /** How many waits are running. */
  get running(): number {
    return this.cancels.size;
  }

  /** Throws when the node is not configured, and when the plugin stops during the wait. */
  async wait(config: Config): Promise<WaitOutput> {
    const target = targetOf(config);
    const condition = target && waitConditionOf(config, target.offered);
    const seconds = waitSecondsOf(config);
    if (!target || !condition || seconds === null) throw new Error('The Matter wait for state node is not configured.');
    if (this.stopped) throw new Error(WAIT_CANCELLED);
    return this.run(target, condition, seconds * 1_000);
  }

  private run(target: Target, condition: WaitCondition, limitMs: number): Promise<WaitOutput> {
    return new Promise((resolve, reject) => {
      // Listening first: nothing can arrive between the look at the current value and the first report.
      const release = this.devices.watch(target.nodeId);
      const stopListening = this.devices.onUpdate((model, update) => {
        if (model.nodeId === target.nodeId) check(model, update);
      });
      const cleanUp = () => {
        clearTimeout(timer);
        stopListening();
        release();
        this.cancels.delete(cancel);
      };
      const finish = (outcome: WaitOutcome, reading: Reading) => {
        const model = this.devices.model(target.nodeId);
        cleanUp();
        resolve({ ...stateOutput(target, reading, model), outcome });
      };
      const cancel = () => {
        cleanUp();
        reject(new Error(WAIT_CANCELLED));
      };
      const check = (model: DeviceModel, update?: DeviceUpdate) => {
        const { endpointId, ref, offered } = target;
        if (update && !concerns(model, update, endpointId)) return;
        const reading = model.gone
          ? null
          : model.reading(endpointId, ref, update?.kind === 'report' ? update.arrival : undefined);
        if (!reading) return finish('detached', unavailable(null, 'device_unreachable', offered.value.unit));
        // Without the sidecar, and until its values were read again after an outage, nobody vouches for the last one.
        if (!this.devices.isVerified(target.nodeId) || !reading.available || reading.value === null) return;
        if (meets(condition, reading.value)) finish('matched', reading);
      };
      const timer = setTimeout(() => {
        const reading = this.devices.model(target.nodeId)?.reading(target.endpointId, target.ref) ?? null;
        finish('timeout', unavailable(reading, 'timeout', target.offered.value.unit));
      }, limitMs);
      this.cancels.add(cancel);
      const model = this.devices.model(target.nodeId);
      if (model) check(model);
    });
  }
}

/** Reports of other parts say nothing about the awaited value, unless they tell whether its part can be reached. */
const concerns = (model: DeviceModel, update: DeviceUpdate, endpointId: number): boolean => {
  if (update.kind === 'event') return false;
  if (update.kind !== 'report' && update.kind !== 'activity') return true;
  return (
    update.endpointId === endpointId || (update.kind === 'report' && model.decidesReach(update.arrival, endpointId))
  );
};
