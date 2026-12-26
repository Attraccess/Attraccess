// The Zigbee devices and groups as Attraccess' device nodes, Devices page and resource page use them.
import type {
  DeviceActionRequest,
  DeviceActionResult,
  DeviceDescription,
  DeviceObservation,
  DeviceObserver,
  DevicePictureRequest,
  DeviceProvider,
  DeviceProviderRegistration,
  DeviceReading,
  DeviceReadRequest,
  PluginContext,
} from '@attraccess/plugins-backend-sdk';
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { BridgesService, type Located } from '../bridge/bridges.service';
import { zigbee2mqttPicture } from '../features/pictures';
import { asRefusal, badRequest, NO_DEVICE, notFound } from '../refusals';
import { newNameProblem } from '../z2m/topics';
import { executeAction } from './actions';
import { describeLocated, deviceIdOf } from './describe';
import { Z2M_LOGO } from './logo';
import { Zigbee2MqttObservation } from './observation';
import { readState } from './read';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
const CHANGED_AFTER_MS = 200;

@Injectable()
export class Zigbee2MqttDeviceProvider
  implements DeviceProvider, OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  readonly name = 'Zigbee2MQTT';
  private registration: DeviceProviderRegistration | null = null;
  private readonly observations = new Set<Zigbee2MqttObservation>();
  private stopListening: (() => void) | null = null;
  private changed: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(BridgesService) private readonly bridges: BridgesService,
  ) {}

  onModuleInit(): void {
    const registration = this.context.devices.register(this);
    this.registration = registration;
    this.stopListening = this.bridges.on(({ kind }) => {
      if (kind !== 'inventory' && kind !== 'bridges') return;
      this.changed ??= setTimeout(() => {
        this.changed = null;
        registration.changed();
      }, CHANGED_AFTER_MS);
      this.changed.unref?.();
    });
  }

  onApplicationBootstrap(): void {
    this.registration?.setReady(true);
  }

  onModuleDestroy(): void {
    this.stopListening?.();
    if (this.changed) clearTimeout(this.changed);
    for (const observation of this.observations) observation.release();
    this.observations.clear();
    this.registration?.unregister();
    this.registration = null;
  }

  private describeOne(located: Located): DeviceDescription {
    return describeLocated(located, { pictures: this.bridges.pictures });
  }

  /**
   * What the connections have listed; one that never did is left out. Throws while none of them ever did: an empty list
   * would say there are no devices.
   */
  async list(): Promise<DeviceDescription[]> {
    await this.bridges.sync();
    const connections = this.bridges.all();
    if (!connections.some((connection) => connection.inventory)) this.bridges.assertKnown();
    const seen = new Set<string>();
    return connections.flatMap((connection) => {
      const inventory = connection.inventory;
      if (!inventory) return [];
      const entries: Located[] = [
        ...inventory.devices.map((device) => ({ connection, device })),
        ...inventory.groups.map((group) => ({ connection, group })),
      ];
      return entries.flatMap((entry) => {
        const id = deviceIdOf(entry);
        if (!id || seen.has(id)) return [];
        seen.add(id);
        // Where it is heard now, when two installations list it.
        return [this.describeOne(this.bridges.locate(id) ?? entry)];
      });
    });
  }

  async describe(deviceId: string): Promise<DeviceDescription | null> {
    const located = this.bridges.locate(deviceId);
    return located && this.describeOne(located);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    const observation = new Zigbee2MqttObservation(deviceId, observer, this.bridges);
    this.observations.add(observation);
    return {
      release: () => {
        observation.release();
        this.observations.delete(observation);
      },
    };
  }

  read(request: DeviceReadRequest): Promise<DeviceReading> {
    return readState(this.bridges, request);
  }

  execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    return executeAction(this.bridges, this.context, request);
  }

  private requireDevice(deviceId: string) {
    const located = this.bridges.locate(deviceId);
    if (!located?.device) throw notFound(NO_DEVICE);
    return located;
  }

  async rename(deviceId: string, name: string): Promise<void> {
    const { connection, device } = this.requireDevice(deviceId);
    const problem = newNameProblem(name);
    if (problem) {
      throw badRequest({
        en: `Zigbee2MQTT does not take this name: ${problem.en}.`,
        de: `Zigbee2MQTT nimmt diesen Namen nicht an: ${problem.de}.`,
      });
    }
    const to = name.trim();
    if (to === device.name) return;
    await connection.request('device/rename', { from: device.name, to }).catch(asRefusal);
  }

  /** Takes the device out of the Zigbee network. */
  async remove(deviceId: string): Promise<void> {
    const { connection } = this.requireDevice(deviceId);
    await connection.request('device/remove', { id: deviceId }).catch(asRefusal);
  }

  async picture({ kind, key, signal }: DevicePictureRequest): Promise<Uint8Array | null> {
    if (kind === 'logo') return key === 'zigbee2mqtt' ? Buffer.from(Z2M_LOGO, 'base64') : null;
    // "No picture" would be remembered long after pictures were switched on again.
    if (!(await this.bridges.picturesEnabled())) throw new Error('Product pictures are switched off.');
    return zigbee2mqttPicture(key, signal);
  }
}
