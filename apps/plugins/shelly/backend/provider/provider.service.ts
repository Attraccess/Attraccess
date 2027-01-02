// The Shellys as Attraccess' device nodes, Devices page and resource page use them (ATT-1575). A device is named by its
// hardware ID; one that never told it is only on the Shelly page.
import {
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DevicePictureRequest,
  type DeviceProvider,
  type DeviceProviderRegistration,
  type DeviceReading,
  type DeviceReadRequest,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ShellyNetworkError } from '../communication/http-client';
import { ShellySessionService, STEP_TIMEOUT_MS } from '../communication/session.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { ShellyMqttService } from '../devices/mqtt/service';
import { DeviceRegistryService, type IdentifiedDevice } from '../devices/registry/service';
import { componentKey, type StateKey } from '../state/component';
import { readComponents } from '../state/read-components';
import { ShellyActionService } from './action.service';
import { ShellyContactService } from './contact.service';
import { describeDevice, toReading } from './describe';
import { SHELLY_LOGO } from './logo';
import { problemOf } from './failures';
import { ShellyHealthBook } from './health';
import { ShellyObservation } from './observation';
import { ShellyWatcherFactory } from './watchers';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

@Injectable()
export class ShellyDeviceProvider implements DeviceProvider, OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  readonly name = 'Shelly';
  private registration: DeviceProviderRegistration | null = null;
  private readonly observations = new Set<ShellyObservation>();
  private readonly stopListening: (() => void)[] = [];

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellySessionService) private readonly sessions: ShellySessionService,
    @Inject(ShellyContactService) private readonly contacts: ShellyContactService,
    @Inject(ShellyHealthBook) private readonly health: ShellyHealthBook,
    @Inject(ShellyWatcherFactory) private readonly watchers: ShellyWatcherFactory,
    @Inject(ShellyActionService) private readonly actions: ShellyActionService,
    @Inject(ShellyMqttService) private readonly mqtt: ShellyMqttService,
  ) {}

  onModuleInit(): void {
    const registration = this.context.devices.register(this);
    this.registration = registration;
    this.stopListening.push(
      this.registry.onChange(() => registration.changed()),
      this.health.onChange(() => registration.changed()),
    );
  }

  onApplicationBootstrap(): void {
    this.registration?.setReady(true);
  }

  onModuleDestroy(): void {
    for (const stop of this.stopListening.splice(0)) stop();
    for (const observation of this.observations) observation.release();
    this.observations.clear();
    this.registration?.unregister();
    this.registration = null;
  }

  private describeRecord(device: IdentifiedDevice): DeviceDescription {
    return describeDevice(device, this.health.of(device.hardwareId));
  }

  /** Answers with what is known, and asks in the background the devices that were not heard for a while. */
  async list(): Promise<DeviceDescription[]> {
    const devices = await this.registry.listIdentified();
    const heard = new Set([...this.observations].map((observation) => observation.heardId));
    void this.contacts.refresh(({ hardwareId }) => hardwareId === null || !heard.has(hardwareId));
    return devices.map((device) => this.describeRecord(device));
  }

  /** Every Shelly shows the Shelly logo. */
  async picture({ kind, key }: DevicePictureRequest): Promise<Uint8Array | null> {
    return kind === 'logo' && key === 'shelly' ? Buffer.from(SHELLY_LOGO, 'base64') : null;
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const device = await this.registry.findByHardwareId(deviceId);
    return device && this.describeRecord(device);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const observation = new ShellyObservation(deviceId, observer, {
      registry: this.registry,
      health: this.health,
      createWatcher: (device, events) => this.watchers.create(device, events),
      learn: (device, status) => this.contacts.learn(device, status),
      warn: (message) => this.context.logger.warn?.(message),
    });
    this.observations.add(observation);
    return {
      release: () => {
        observation.release();
        this.observations.delete(observation);
      },
    };
  }

  /** The device says it now, or there is no value. */
  async read({ deviceId, part, state, timeoutMs }: DeviceReadRequest): Promise<DeviceReading> {
    const device = await this.registry.findByHardwareId(deviceId);
    if (!device) return unavailableReading('not_reported');
    try {
      const status = await this.credentials.withCredentials(device, (credentials) =>
        this.sessions.use(
          device,
          credentials,
          (session) => session.status(),
          Math.max(1, Math.min(timeoutMs, STEP_TIMEOUT_MS)),
        ),
      );
      const component = readComponents(device, status).find((candidate) => componentKey(candidate) === part);
      const value = component?.values[state as StateKey] ?? { value: null, reason: 'not_reported' as const };
      return toReading(value, state as StateKey, new Date().toISOString());
    } catch (error) {
      return unavailableReading(
        error instanceof ShellyNetworkError && error.timedOut ? 'timeout' : problemOf(error).reason,
      );
    }
  }

  execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    return this.actions.execute(request);
  }

  /**
   * Removes the device from the registry, and (best effort) the broker user Attraccess created for it. The device
   * itself is not changed. A broker user that could not be removed is logged: the administrator removes it by hand.
   */
  async remove(deviceId: string): Promise<void> {
    const device = await this.registry.findByHardwareId(deviceId);
    if (!device) return;
    const revokeFailed = await this.mqtt.revokeForDevice(device.id);
    if (revokeFailed) {
      this.context.logger.warn?.(
        `Shelly ${deviceId} was removed, but its broker user "${revokeFailed.username}" could not be removed from the MQTT server ${revokeFailed.mqttServerId}: remove it by hand.`,
      );
    }
    await this.registry.delete(device.id);
  }
}
