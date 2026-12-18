// Offers the devices administrators define to flows and pages, like a plugin offers its own: one provider for the HTTP
// devices (`http-device.provider.ts`) and one for the MQTT devices (`mqtt-device.provider.ts`). What both do alike is here.
import type { CustomDeviceProviderKey } from '@attraccess/application-models';
import type {
  DeviceActionRequest,
  DeviceActionResult,
  DeviceDescription,
  DeviceHealth,
  DeviceObservation,
  DeviceObserver,
  DeviceProvider,
  DeviceProviderRegistration,
  DeviceReading,
  DeviceReadRequest,
} from '@attraccess/plugins-backend-sdk';
import { Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { checkedDescription } from '../model/description-check';
import { DeviceProviderRegistry } from '../provider-registry.service';
import type { CustomDeviceServiceBase } from './custom-device-service.base';
import type { StoredDevice } from './device-store.port';
import { UNKNOWN } from './model/description';
import type { CustomDeviceObservation, ObservedRecord } from './observation/custom-device-observation';

// inheritance: HTTP and MQTT devices share one lifecycle (provider contract); the generic base keeps their data models apart, as the kinds differ only in their definition type.
export abstract class CustomDeviceProvider<Stored extends ObservedRecord & StoredDevice<unknown>>
  implements DeviceProvider, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(CustomDeviceProvider.name);
  private readonly observations = new Map<string, Set<CustomDeviceObservation<Stored>>>();
  private registration: DeviceProviderRegistration | null = null;
  private stopListening: () => void = () => undefined;

  protected constructor(
    /** What the Devices page shows as the name of the provider. */
    readonly name: string,
    private readonly key: CustomDeviceProviderKey,
    private readonly registry: DeviceProviderRegistry,
    protected readonly devices: Pick<
      CustomDeviceServiceBase<unknown, Stored, unknown>,
      'onChange' | 'records' | 'record'
    >,
  ) {}

  abstract read(request: DeviceReadRequest): Promise<DeviceReading>;
  abstract execute(request: DeviceActionRequest): Promise<DeviceActionResult>;

  protected abstract describeRecord(record: Stored, health: DeviceHealth): DeviceDescription;
  protected abstract observationOf(deviceId: string, observer: DeviceObserver): CustomDeviceObservation<Stored>;

  onModuleInit(): void {
    this.stopListening = this.devices.onChange((id) => {
      for (const observation of this.observations.get(id) ?? []) void observation.load();
      this.registration?.changed();
    });
    this.registration = this.registry.register(this.key, this);
    this.registration.setReady(true);
  }

  onModuleDestroy(): void {
    this.stopListening();
    this.registration?.unregister();
    this.registration = null;
  }

  async list(): Promise<readonly DeviceDescription[]> {
    // One record that cannot be described (a stored definition the code no longer understands) must not make the
    // provider unavailable for every other device: it is left out of the list, and said in the log.
    return (await this.devices.records()).flatMap((record) => {
      try {
        return [checkedDescription(this.descriptionOf(record))];
      } catch (error) {
        this.logger.error(`The ${this.key} device ${record.id} cannot be described and is left out: ${String(error)}`);
        return [];
      }
    });
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const record = await this.devices.record(deviceId);
    return record && this.descriptionOf(record);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const observation = this.observationOf(deviceId, observer);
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
    return this.describeRecord(record, observation?.health ?? UNKNOWN);
  }
}
