// The devices somebody looks at: trigger nodes, waits, reads and open pages. Each one is observed once at its provider,
// however many look at it, and everything the provider says is applied in order to an in-memory model. Nothing is
// stored. A provider that appears later is asked then; one that goes away leaves the last known values behind.
import type {
  DeviceEventOccurrence,
  DeviceObservation,
  DeviceObserver,
  DeviceStateReading,
  DeviceStateRef,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { DeviceModel, UNKNOWN_HEALTH } from './model/device-model';
import { DeviceProviderRegistry } from './provider-registry.service';

/** What a watcher is told after the model changed. */
export type DeviceUpdate =
  /** The device was read as a whole: its values were not seen changing. */
  | { kind: 'snapshot' }
  /** Every value is current again. */
  | { kind: 'verified' }
  | { kind: 'readings'; changes: readonly DeviceStateRef[]; live: boolean }
  | { kind: 'health' }
  | { kind: 'event'; event: DeviceEventOccurrence }
  /** Its description changed, or it is gone. */
  | { kind: 'device' }
  | { kind: 'interrupted' };

export type DeviceUpdateListener = (model: DeviceModel, update: DeviceUpdate) => void;

type Focus = readonly DeviceStateRef[] | 'all';
type Look = { focus: Focus; health: boolean };

type Watched = {
  model: DeviceModel;
  looks: Map<symbol, Look>;
  observation: DeviceObservation | null;
  /** Counts the observations, so a released one cannot change the model any more. */
  turn: number;
  /** The focus the provider was last told, the health included, to say it only when it changed. */
  told: string;
};

export const PROVIDER_MISSING = 'provider_missing';

const keyOf = (provider: string, deviceId: string) => JSON.stringify([provider, deviceId]);

function union(looks: readonly Look[]): Focus {
  const states = new Map<string, DeviceStateRef>();
  for (const { focus } of looks) {
    if (focus === 'all') return 'all';
    for (const { part, state } of focus) states.set(JSON.stringify([part, state]), { part, state });
  }
  return [...states.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, ref]) => ref);
}

/** When a provider that could not observe a device is asked again. */
const OBSERVE_AGAIN_MS = 30_000;

@Injectable()
export class DeviceWatchService implements OnModuleDestroy {
  private readonly logger = new Logger(DeviceWatchService.name);
  private readonly devices = new Map<string, Watched>();
  private readonly listeners = new Set<DeviceUpdateListener>();
  private readonly stop: () => void;

  constructor(private readonly registry: DeviceProviderRegistry) {
    this.stop = registry.onChange(({ kind, key }) => {
      for (const watched of [...this.devices.values()]) {
        if (watched.model.provider !== key) continue;
        if (kind === 'registered') this.observe(watched);
        if (kind === 'unregistered') this.lose(watched);
      }
    });
  }

  onModuleDestroy(): void {
    this.stop();
    for (const watched of this.devices.values()) this.unobserve(watched);
    this.devices.clear();
    this.listeners.clear();
  }

  onUpdate(listener: DeviceUpdateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Keeps a device's model until the returned release is called. `focus`: the states that are looked at. `health`: the
   * health is looked at, too, as whoever looks at everything does.
   */
  watch(provider: string, deviceId: string, focus: Focus = 'all', { health = focus === 'all' } = {}): () => void {
    const key = keyOf(provider, deviceId);
    const user = Symbol(key);
    const look: Look = { focus, health };
    let watched = this.devices.get(key);
    if (watched) {
      watched.looks.set(user, look);
      this.tellFocus(watched);
    } else {
      watched = {
        model: new DeviceModel(provider, deviceId),
        looks: new Map([[user, look]]),
        observation: null,
        turn: 0,
        told: '',
      };
      this.devices.set(key, watched);
      if (this.registry.get(provider)) this.observe(watched);
      else watched.model.interrupt(PROVIDER_MISSING);
    }
    const held = watched;
    return () => {
      if (!held.looks.delete(user)) return;
      if (held.looks.size > 0) return this.tellFocus(held);
      this.unobserve(held);
      if (this.devices.get(key) === held) this.devices.delete(key);
    };
  }

  /** The device as far as its provider told; null while nobody watches it. */
  model(provider: string, deviceId: string): DeviceModel | null {
    return this.devices.get(keyOf(provider, deviceId))?.model ?? null;
  }

  /** Keeps a value the device was just asked for as the last known one. Nobody is told: it is no report. */
  learn({ provider, deviceId }: { provider: string; deviceId: string }, entry: DeviceStateReading): void {
    this.model(provider, deviceId)?.learn(entry);
  }

  /** Events of the device that were told before and still stand at its source. */
  kept(provider: string, deviceId: string): readonly DeviceEventOccurrence[] {
    return this.devices.get(keyOf(provider, deviceId))?.observation?.kept?.() ?? [];
  }

  /**
   * Watches a device until `look` finds what it looks for or the time is over, whichever comes first. Null then.
   */
  async until<T>(
    provider: string,
    deviceId: string,
    focus: Focus,
    timeoutMs: number,
    look: (model: DeviceModel) => T | null,
  ): Promise<T | null> {
    const release = this.watch(provider, deviceId, focus);
    const found = (): T | null => {
      const model = this.model(provider, deviceId);
      return model && look(model);
    };
    try {
      const first = found();
      if (first !== null || timeoutMs <= 0) return first;
      return await new Promise<T | null>((resolve) => {
        const finish = (value: T | null) => {
          clearTimeout(timer);
          stop();
          resolve(value);
        };
        const stop = this.onUpdate((model) => {
          if (model.provider !== provider || model.deviceId !== deviceId) return;
          const value = look(model);
          if (value !== null) finish(value);
        });
        const timer = setTimeout(() => finish(found()), timeoutMs);
      });
    } finally {
      release();
    }
  }

  // --- observing ---------------------------------------------------------------------------------

  private observe(watched: Watched): void {
    this.unobserve(watched);
    const { model } = watched;
    const entry = this.registry.get(model.provider);
    if (!entry) return;
    const turn = (watched.turn += 1);
    try {
      const observation = entry.provider.observe(model.deviceId, this.observerOf(watched, turn));
      // The provider may have been released while it was being asked.
      if (watched.turn !== turn) return observation.release();
      watched.observation = observation;
      watched.told = '';
      this.tellFocus(watched);
    } catch (error) {
      this.logger.error(`${entry.provider.name} could not observe the device ${model.deviceId}`, stackOf(error));
      model.interrupt('provider_unavailable');
      const again = () => watched.turn === turn && watched.looks.size > 0 && this.observe(watched);
      setTimeout(again, OBSERVE_AGAIN_MS).unref();
    }
  }

  private unobserve(watched: Watched): void {
    watched.turn += 1;
    const { observation } = watched;
    watched.observation = null;
    try {
      observation?.release();
    } catch (error) {
      this.logger.error(`An observation of the device ${watched.model.deviceId} did not end`, stackOf(error));
    }
  }

  private lose(watched: Watched): void {
    this.unobserve(watched);
    // Nobody says any more how the device is. What it was last must not be taken as the health found at a return.
    watched.model.health = UNKNOWN_HEALTH;
    watched.model.interrupt(PROVIDER_MISSING);
    this.notify(watched.model, { kind: 'interrupted' });
  }

  private tellFocus(watched: Watched): void {
    const { observation } = watched;
    if (!observation?.focus) return;
    const looks = [...watched.looks.values()];
    const focus = union(looks);
    const health = looks.some((look) => look.health);
    const told = JSON.stringify([focus, health]);
    if (told === watched.told) return;
    watched.told = told;
    try {
      observation.focus(focus, { health });
    } catch (error) {
      this.logger.error(`The device ${watched.model.deviceId} could not be focused`, stackOf(error));
    }
  }

  private observerOf(watched: Watched, turn: number): DeviceObserver {
    const { model } = watched;
    const apply = (change: () => DeviceUpdate) => {
      if (watched.turn !== turn) return;
      try {
        this.notify(model, change());
      } catch (error) {
        this.logger.error(`An update of the device ${model.deviceId} could not be applied`, stackOf(error));
      }
    };
    return {
      snapshot: (device, readings, options) =>
        apply(() => {
          model.replace(device, readings, options?.settling !== true);
          return { kind: 'snapshot' };
        }),
      settled: () =>
        apply(() => {
          model.verified = model.interruption === null && !model.gone && model.known;
          return { kind: 'verified' };
        }),
      readings: (changes, { live }) =>
        apply(() => {
          model.apply(changes);
          return { kind: 'readings', changes, live };
        }),
      health: (health) =>
        apply(() => {
          model.health = health;
          return { kind: 'health' };
        }),
      event: (event) => apply(() => ({ kind: 'event', event })),
      device: (device) =>
        apply(() => {
          model.describe(device);
          return { kind: 'device' };
        }),
      interrupted: (reason) =>
        apply(() => {
          model.interrupt(reason);
          return { kind: 'interrupted' };
        }),
    };
  }

  private notify(model: DeviceModel, update: DeviceUpdate): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(model, update);
      } catch (error) {
        this.logger.error(`A flow could not judge an update of the device ${model.deviceId}`, stackOf(error));
      }
    }
  }
}

const stackOf = (error: unknown) => (error instanceof Error ? error.stack : String(error));
