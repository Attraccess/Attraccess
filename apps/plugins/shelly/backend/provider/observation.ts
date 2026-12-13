// One Shelly observed for flows and open pages: a connection the device reports on (Gen2+) or a poll (Gen1), for as long
// as somebody looks. It follows the record: another address, password or generation means another connection, and a
// deleted record ends it.
import type { DeviceHealth, DeviceObserver, DeviceStateReading } from '@attraccess/plugins-backend-sdk';
import type { DeviceRegistryService, IdentifiedDevice } from '../devices/registry/service';
import { countedEvents, type ButtonEvent } from '../state/button-events';
import { componentsOf, readComponents } from '../state/read-components';
import type { DeviceWatcher, WatcherEvents } from '../watch/device-watcher';
import { describeDevice, readingsOf } from './describe';
import { problemOf } from './failures';
import type { ShellyHealthBook } from './health';

export interface ObservationContext {
  registry: Pick<DeviceRegistryService, 'findByHardwareId' | 'findAdminPassword' | 'onChange'>;
  health: ShellyHealthBook;
  createWatcher(device: IdentifiedDevice, events: WatcherEvents): DeviceWatcher;
  /** Keeps what the device has for when it cannot be asked. */
  learn(device: IdentifiedDevice, status: unknown): Promise<void>;
  warn(message: string): void;
}

/** Equal while nothing about a device changed that its observer should know. */
const sayable = (device: IdentifiedDevice) =>
  JSON.stringify(describeDevice(device, { state: 'unknown', reason: null, since: null }));
const keyOf = ({ part, state }: DeviceStateReading) => `${part} ${state}`;
const valueOf = ({ reading }: DeviceStateReading) => JSON.stringify([reading.value, reading.reason]);

const healthKey = (state: DeviceHealth['state'], reason: string | null) => JSON.stringify([state, reason]);

export class ShellyObservation {
  private device: IdentifiedDevice | null = null;
  private signature: string | null = null;
  private watcher: DeviceWatcher | null = null;
  /** The last status; null while the device is not heard. */
  private status: unknown = null;
  private known = new Map<string, string>();
  /** The observer knows the device, heard or not. */
  private described = false;
  /** Why the device is not heard, as the observer was told. */
  private interruption: string | null = null;
  /**
   * The health the observer was told last. Other contacts, such as a look at the list, also write to the health book, so
   * what is news there says nothing about this observer.
   */
  private toldHealth: string | null = null;
  private released = false;
  private syncing: Promise<void> = Promise.resolve();
  private readonly stopListening: () => void;

  constructor(
    private readonly hardwareId: string,
    private readonly observer: DeviceObserver,
    private readonly context: ObservationContext,
  ) {
    this.stopListening = context.registry.onChange((id) => {
      if (this.device === null || this.device.id === id) this.sync();
    });
    this.sync();
  }

  /** The hardware ID of the device while it is heard. */
  get heardId(): string | null {
    return this.status === null ? null : this.hardwareId;
  }

  release(): void {
    this.released = true;
    this.stopListening();
    this.watcher?.stop();
  }

  /** One at a time, so an older answer of the registry never comes last. */
  private sync(): void {
    this.syncing = this.syncing.then(async () => {
      if (this.released) return;
      try {
        const device = await this.context.registry.findByHardwareId(this.hardwareId);
        const signature = device && (await this.signatureOf(device));
        if (!this.released) this.follow(device, signature);
      } catch (error) {
        // The observation goes on as it is until the next change.
        this.context.warn(`The Shelly ${this.hardwareId} could not be looked up: ${String(error)}`);
      }
    });
  }

  /** Where and how the device is reached. Only compared; the password in it is the encrypted one. */
  private async signatureOf(device: IdentifiedDevice): Promise<string> {
    const password = device.authState === 'required' ? await this.context.registry.findAdminPassword(device.id) : null;
    return JSON.stringify([device.ipAddress, device.generation, device.authState, password?.encrypted]);
  }

  private follow(device: IdentifiedDevice | null, signature: string | null): void {
    const before = this.device;
    if (signature !== this.signature) {
      this.watcher?.stop();
      this.watcher = null;
      this.signature = signature;
      if (device && this.status !== null) this.interrupt('reconnecting');
    }
    if (!device) return this.gone();
    // What a device that is heard has, it says itself; the record may still be behind.
    this.device = this.status !== null && before ? { ...device, components: before.components } : device;
    if (this.described && before && sayable(before) !== sayable(this.device)) this.sayDevice(this.device);
    if (!this.watcher) this.watch(this.device);
  }

  private gone(): void {
    this.device = null;
    this.status = null;
    this.described = false;
    this.interruption = null;
    this.toldHealth = null;
    this.observer.device(null);
  }

  private watch(device: IdentifiedDevice): void {
    this.watcher = this.context.createWatcher(device, {
      onStatus: (status) => this.heard(status),
      onEvent: (event) => this.sayEvents([event]),
      onUnavailable: (error) => this.unavailable(error),
    });
    this.watcher.start();
  }

  private sayDevice(device: IdentifiedDevice): void {
    this.described = true;
    this.observer.device(describeDevice(device, this.context.health.of(this.hardwareId)));
  }

  private heard(status: unknown): void {
    if (this.released || !this.device) return;
    const previous = this.status;
    this.status = status;
    const readings = readComponents(this.device, status);
    const device = { ...this.device, components: componentsOf(readings) };
    const isNew = sayable(device) !== sayable(this.device);
    if (isNew) this.learn(this.device, status);
    this.device = device;
    this.context.health.set(this.hardwareId, 'reachable');
    this.toldHealth = healthKey('reachable', null);
    const said = readingsOf(readings, new Date().toISOString());
    if (previous === null) {
      this.remember(said);
      this.described = true;
      this.interruption = null;
      this.observer.snapshot(describeDevice(device, this.context.health.of(this.hardwareId)), said);
      return;
    }
    if (isNew) this.sayDevice(device);
    this.sayChanges(said);
    if (device.generation === 1) this.sayEvents(countedEvents(previous, status));
  }

  private learn(device: IdentifiedDevice, status: unknown): void {
    this.context
      .learn(device, status)
      .catch((error) => this.context.warn(`The parts of "${device.name}" could not be stored: ${String(error)}`));
  }

  private remember(readings: readonly DeviceStateReading[]): void {
    this.known = new Map(readings.map((entry) => [keyOf(entry), valueOf(entry)]));
  }

  private sayChanges(readings: readonly DeviceStateReading[]): void {
    const changed = readings.filter((entry) => this.known.get(keyOf(entry)) !== valueOf(entry));
    // A state the device did not have before was not seen changing.
    const [live, first] = [true, false].map((seen) => changed.filter((entry) => this.known.has(keyOf(entry)) === seen));
    this.remember(readings);
    if (first.length > 0) this.observer.readings(first, { live: false });
    if (live.length > 0) this.observer.readings(live, { live: true });
  }

  private sayEvents(events: readonly ButtonEvent[]): void {
    if (this.released || this.status === null) return;
    const observedAt = new Date().toISOString();
    for (const { part, event, reported } of events) {
      this.observer.event({ part, event, data: { event, reported }, observedAt });
    }
  }

  private unavailable(error: unknown): void {
    if (this.released || !this.device) return;
    const { state, reason } = problemOf(error);
    if (!this.described) this.sayDevice(this.device);
    this.context.health.set(this.hardwareId, state, reason);
    const health = healthKey(state, reason);
    if (health !== this.toldHealth) {
      this.toldHealth = health;
      this.observer.health(this.context.health.of(this.hardwareId));
    }
    this.interrupt(reason);
  }

  private interrupt(reason: string): void {
    this.status = null;
    if (this.interruption === reason) return;
    this.interruption = reason;
    this.observer.interrupted(reason);
  }
}
