// Offers the devices administrators define to flows and pages, like a plugin offers its own: one provider for the HTTP
// devices (`http-device.provider.ts`) and one for the MQTT devices (`mqtt-device.provider.ts`). Each builds one
// `CustomDeviceRegistration`, which does what both do alike: registering, listing, describing and observing.
import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type {
  DeviceDescription,
  DeviceHealth,
  DeviceObservation,
  DeviceObserver,
  DeviceProvider,
  DeviceProviderRegistration,
} from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { checkedDescription } from '../model/description-check';
import type { DeviceProviderRegistry } from '../provider-registry.service';
import type { StoredDevice } from './device-store.port';
import { UNKNOWN } from './model/description';
import type { CustomDeviceObservation, ObservedRecord } from './observation/custom-device-observation';

/** What a kind of device brings to its registration. */
export interface RegisteredKind<Stored extends ObservedRecord & StoredDevice<unknown>> {
  key: CustomDeviceProviderKey;
  /** The provider registered under `key`. */
  provider: DeviceProvider;
  registry: DeviceProviderRegistry;
  devices: {
    /** Tells the ID of every device that was created, changed or deleted. */
    onChange(listener: (id: string) => void): () => void;
    records(): Promise<Stored[]>;
    record(id: string): Promise<Stored | null>;
  };
  describe(record: Stored, health: DeviceHealth): DeviceDescription;
  observationOf(deviceId: string, observer: DeviceObserver): CustomDeviceObservation<Stored>;
}

const logger = new Logger('CustomDeviceRegistration');

/** The provider of one kind in the registry, with the observations of its devices. */
export class CustomDeviceRegistration<Stored extends ObservedRecord & StoredDevice<unknown>> {
  private readonly observations = new Map<string, Set<CustomDeviceObservation<Stored>>>();
  private registration: DeviceProviderRegistration | null = null;
  private stopListening: () => void = () => undefined;

  constructor(private readonly kind: RegisteredKind<Stored>) {}

  /** Registers the provider; from now on a change of a device is told to its observations and the registry. */
  start(): void {
    this.stopListening = this.kind.devices.onChange((id) => {
      for (const observation of this.observations.get(id) ?? []) void observation.load();
      this.registration?.changed();
    });
    this.registration = this.kind.registry.register(this.kind.key, this.kind.provider);
    this.registration.setReady(true);
  }

  stop(): void {
    this.stopListening();
    this.registration?.unregister();
    this.registration = null;
  }

  async list(): Promise<readonly DeviceDescription[]> {
    // One record that cannot be described (a stored definition the code no longer understands) must not make the
    // provider unavailable for every other device: it is left out of the list, and said in the log.
    return (await this.kind.devices.records()).flatMap((record) => {
      try {
        return [checkedDescription(this.descriptionOf(record))];
      } catch (error) {
        logger.error(`The ${this.kind.key} device ${record.id} cannot be described and is left out: ${String(error)}`);
        return [];
      }
    });
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const record = await this.kind.devices.record(deviceId);
    return record && this.descriptionOf(record);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const observation = this.kind.observationOf(deviceId, observer);
    const own = this.observations.get(deviceId) ?? new Set();
    this.observations.set(deviceId, own.add(observation));
    return {
      release: () => {
        observation.release();
        own.delete(observation);
        if (own.size === 0 && this.observations.get(deviceId) === own) this.observations.delete(deviceId);
      },
      focus: (states, options) => observation.focus(states, options),
      kept: () => observation.kept(),
    };
  }

  private descriptionOf(record: Stored): DeviceDescription {
    const [observation] = this.observations.get(record.id) ?? [];
    return this.kind.describe(record, observation?.health ?? UNKNOWN);
  }
}
