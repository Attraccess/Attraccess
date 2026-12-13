import type {
  DeviceDescription,
  DeviceHealth,
  DeviceObservation,
  DeviceObserver,
  DeviceReading,
  DeviceStateReading,
} from '@attraccess/plugins-backend-sdk';
import type { WagoFaultMessage } from '../protocol/index';
import { FAULT_EVENT } from './description';
import type { ChannelSample } from './live/model';

/** What an observation asks about its controller. */
export interface ObservedController {
  describe(): Promise<DeviceDescription | null>;
  health(): DeviceHealth;
  read(part: string, state: string, device: DeviceDescription): DeviceReading;
  /** The device could not be described; it is tried again with the next change. */
  failed(error: unknown): void;
}

const keyOf = ({ part, state }: DeviceStateReading) => JSON.stringify([part, state]);
const withoutHealth = (device: DeviceDescription) => JSON.stringify({ ...device, health: null });

const sameReading = (a: DeviceReading, b: DeviceReading) =>
  a.available === b.available && a.value === b.value && a.reason === b.reason && a.observedAt === b.observedAt;

/**
 * Tells one observer about one controller. While the controller is not `reachable` nothing it said before counts, so
 * that time is an interruption; it ends with a snapshot.
 */
export class ControllerObservation implements DeviceObservation {
  private device: DeviceDescription | null = null;
  private health: DeviceHealth | null = null;
  private readonly told = new Map<string, DeviceReading>();
  /** The observer was given a snapshot of the controller as it is now. */
  private heard = false;
  private gone = false;
  private released = false;
  /** The controller changed since it was described, or could not be described. */
  private outdated = true;
  private loading: Promise<void> = Promise.resolve();

  constructor(
    private readonly controller: ObservedController,
    private readonly observer: DeviceObserver,
    private readonly onRelease: (observation: ControllerObservation) => void,
  ) {
    this.reload();
  }

  release(): void {
    this.released = true;
    this.onRelease(this);
  }

  /** The controller, its channels or their settings may have changed. */
  reload(): void {
    this.outdated = true;
    this.loading = this.loading.then(() => this.load());
  }

  /** Describes the controller once more if that failed the last time. */
  retry(): void {
    this.loading = this.loading.then(() => this.load());
  }

  private async load(): Promise<void> {
    if (this.released || !this.outdated) return;
    this.outdated = false;
    try {
      const device = await this.controller.describe();
      if (!this.released) this.take(device);
    } catch (error) {
      this.outdated = true;
      this.controller.failed(error);
    }
  }

  private take(device: DeviceDescription | null): void {
    const previous = this.device;
    this.device = device;
    if (!device) {
      if (!this.gone) this.observer.device(null);
      this.gone = true;
      this.heard = false;
      return;
    }
    if (!previous) {
      this.gone = false;
      this.snapshot(device, this.controller.health());
      return;
    }
    if (withoutHealth(previous) !== withoutHealth(device)) this.observer.device(device);
    this.update();
  }

  /** Reports what is different since the last time. Cheap, as it also runs on a timer: silence is news too. */
  update(): void {
    if (this.released || !this.device) return;
    const health = this.controller.health();
    if (health.state !== 'reachable') return this.interrupt(health);
    if (!this.heard) return this.snapshot(this.device, health);
    this.tellReadings(this.device);
  }

  /** A fault counts only while the controller is `reachable`, like everything else it says. */
  fault({ channelId, streamId, sequence, timestamp, value }: ChannelSample): void {
    this.update();
    if (this.released || !this.heard || !this.device?.parts.some(({ key }) => key === channelId)) return;
    const { code, message } = value as WagoFaultMessage;
    this.observer.event({
      part: channelId,
      event: FAULT_EVENT,
      id: `${streamId}:${sequence}`,
      data: { code, message, streamId, sequence },
      observedAt: timestamp,
    });
  }

  private interrupt(health: DeviceHealth): void {
    const changed = this.health?.state !== health.state || this.health.reason !== health.reason;
    this.health = health;
    if (changed) this.observer.health(health);
    if (this.heard) this.observer.interrupted(health.reason ?? health.state);
    this.heard = false;
  }

  private snapshot(device: DeviceDescription, health: DeviceHealth): void {
    this.heard = health.state === 'reachable';
    this.health = health;
    this.told.clear();
    const readings = this.readings(device);
    for (const entry of readings) this.told.set(keyOf(entry), entry.reading);
    this.observer.snapshot({ ...device, health }, readings);
  }

  private tellReadings(device: DeviceDescription): void {
    const [seen, found]: [DeviceStateReading[], DeviceStateReading[]] = [[], []];
    for (const entry of this.readings(device)) {
      const before = this.told.get(keyOf(entry));
      if (before && sameReading(before, entry.reading)) continue;
      this.told.set(keyOf(entry), entry.reading);
      // A value that was unavailable counts again; nobody saw it change meanwhile.
      (before?.available ? seen : found).push(entry);
    }
    if (found.length) this.observer.readings(found, { live: false });
    if (seen.length) this.observer.readings(seen, { live: true });
  }

  private readings(device: DeviceDescription): DeviceStateReading[] {
    return device.parts.flatMap(({ key: part, states }) =>
      states.map(({ key: state }) => ({ part, state, reading: this.controller.read(part, state, device) })),
    );
  }
}
