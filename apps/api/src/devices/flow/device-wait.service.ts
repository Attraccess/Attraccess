// The wait node: continues once a state meets a condition, at once when it already does, or once an event happens. A wait
// lives in memory: stopping Attraccess ends it with an error, and a restart does not resume it (like the Wait node).
import { unavailableReading, type DeviceDescription, type DeviceStateRef } from '@attraccess/plugins-backend-sdk';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { DeviceWatchService, PROVIDER_MISSING, type DeviceUpdate } from '../device-watch.service';
import { DeviceTargetGoneError, GONE, NOT_CONFIGURED } from '../errors';
import { meets } from '../model/condition';
import { partOf, type DeviceModel } from '../model/device-model';
import {
  deviceRefOf,
  eventKeyOf,
  partKeyOf,
  passesFilters,
  stateRefOf,
  waitConditionOf,
  waitForOf,
  waitSecondsOf,
  type Config,
  type DeviceRef,
} from '../model/node-config';
import { deviceResult, stateResult, type EventResult, type StateResult, type WaitOutcome } from '../model/node-result';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { definitionOf } from './device-read.service';

export const WAIT_CANCELLED = 'The wait for a device was cancelled: Attraccess is stopping.';

type NoEvent = Omit<EventResult, 'eventId' | 'data' | 'observedAt' | 'observation'> & {
  eventId: null;
  data: null;
  observedAt: null;
  observation: null;
};
export type WaitResult = (StateResult | EventResult | NoEvent) & { outcome: WaitOutcome };

type Finish = (result: WaitResult) => void;
/** Looks at the device after an update (none: as it is now). Throws when it can never match any more. */
type Look = (model: DeviceModel, update: DeviceUpdate | null, finish: Finish) => void;
type Plan = { focus: readonly DeviceStateRef[]; look: Look; timedOut: (model: DeviceModel | null) => WaitResult };

@Injectable()
export class DeviceWaitService implements OnModuleDestroy {
  private readonly cancels = new Set<() => void>();
  private stopped = false;

  constructor(
    private readonly registry: DeviceProviderRegistry,
    private readonly devices: DeviceWatchService,
  ) {}

  onModuleDestroy(): void {
    this.stopped = true;
    for (const cancel of [...this.cancels]) cancel();
  }

  /** How many waits are running. */
  get running(): number {
    return this.cancels.size;
  }

  /** Throws when the node is not configured, when what it waits for is or gets lost, and when Attraccess stops. */
  async wait(config: Config): Promise<WaitResult> {
    const device = deviceRefOf(config);
    const seconds = waitSecondsOf(config);
    const waitFor = waitForOf(config);
    const plan = device && (waitFor === 'event' ? eventPlan(config, device) : waitFor && statePlan(config, device));
    if (!device || !plan || seconds === null) throw new Error(NOT_CONFIGURED);
    if (this.stopped) throw new Error(WAIT_CANCELLED);
    this.registry.require(device.provider);
    return this.run(device, plan, seconds * 1_000);
  }

  private run({ provider, deviceId }: DeviceRef, plan: Plan, limitMs: number): Promise<WaitResult> {
    return new Promise((resolve, reject) => {
      let over = false;
      let release: () => void = () => undefined;
      const end = (settle: () => void) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        stopListening();
        release();
        this.cancels.delete(cancel);
        settle();
      };
      const look = (model: DeviceModel, update: DeviceUpdate | null) => {
        if (over) return;
        try {
          if (model.gone) throw new DeviceTargetGoneError(GONE.device);
          if (model.interruption === PROVIDER_MISSING) this.registry.require(provider);
          plan.look(model, update, (result) => end(() => resolve(result)));
        } catch (error) {
          end(() => reject(error));
        }
      };
      const cancel = () => end(() => reject(new Error(WAIT_CANCELLED)));
      const timer = setTimeout(() => {
        const model = this.devices.model(provider, deviceId);
        end(() => resolve(plan.timedOut(model)));
      }, limitMs);
      // Listening first: nothing can arrive between the look at the current value and the first report.
      const stopListening = this.devices.onUpdate((model, update) => {
        if (model.provider === provider && model.deviceId === deviceId) look(model, update);
      });
      this.cancels.add(cancel);
      release = this.devices.watch(provider, deviceId, plan.focus);
      const model = this.devices.model(provider, deviceId);
      if (model) look(model, null);
      // A provider that answered while it was being watched ended the wait before there was something to release.
      if (over) release();
    });
  }
}

function statePlan(config: Config, device: DeviceRef): Plan | null {
  const ref = stateRefOf(config);
  if (!ref) return null;
  return {
    focus: [ref],
    look: (model, update, finish) => {
      if (update?.kind === 'event' || !model.description) return;
      const condition = waitConditionOf(config, definitionOf(model.description, ref));
      if (!condition) throw new Error(NOT_CONFIGURED);
      const reading = model.reading(ref.part, ref.state);
      // Until its values were read again after an outage, nobody vouches for the last one.
      if (!model.verified || !reading?.available || reading.value === null) return;
      if (meets(condition, reading.value)) {
        finish({ ...stateResult(device, ref, reading, model.name), outcome: 'matched' });
      }
    },
    timedOut: (model) => {
      const reading = unavailableReading('timeout', model?.reading(ref.part, ref.state) ?? null);
      return { ...stateResult(device, ref, reading, model?.name), outcome: 'timeout' };
    },
  };
}

function eventPlan(config: Config, device: DeviceRef): Plan | null {
  const [part, event] = [partKeyOf(config), eventKeyOf(config)];
  if (!part || !event) return null;
  return {
    focus: [],
    look: (model, update, finish) => {
      if (!model.description) return;
      const definition = eventOf(model.description, part, event);
      if (update?.kind !== 'event') return;
      const occurrence = update.event;
      if (occurrence.part !== part || occurrence.event !== event) return;
      // One that happened before the wait is not what it waits for.
      if (occurrence.missed || !passesFilters(config, definition, occurrence.data)) return;
      finish({
        ...deviceResult(device, model.name, part),
        event,
        eventId: occurrence.id ?? null,
        data: occurrence.data,
        observedAt: occurrence.observedAt,
        observation: 'live',
        outcome: 'matched',
      });
    },
    timedOut: (model) => ({
      ...deviceResult(device, model?.name, part),
      event,
      eventId: null,
      data: null,
      observedAt: null,
      observation: null,
      outcome: 'timeout',
    }),
  };
}

function eventOf(description: DeviceDescription, part: string, event: string) {
  const found = partOf(description, part);
  const definition = found?.events.find(({ key }) => key === event);
  if (!definition) throw new DeviceTargetGoneError(found ? GONE.event : GONE.part, description.name);
  return definition;
}
