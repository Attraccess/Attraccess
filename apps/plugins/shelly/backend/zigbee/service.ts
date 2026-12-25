// The Zigbee radio of a Gen4 Shelly, over its own RPC: whether it has one, switching Zigbee on and off and letting it
// look for a network. Pairing itself is Zigbee2MQTT's part, which this plugin does not talk to.
import { Inject, Injectable } from '@nestjs/common';
import { ShellyHttpClient, ShellyHttpStatusError, type DeviceCredentials } from '../communication/http-client';
import { ShellySessionService } from '../communication/session.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { DeviceRegistryService, type IdentifiedDevice } from '../devices/registry/service';

/** The first generation that can speak Zigbee. */
export const ZIGBEE_GENERATION = 4;

@Injectable()
export class ShellyZigbeeService {
  constructor(
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(DeviceCredentialsService) private readonly credentials: DeviceCredentialsService,
    @Inject(ShellyHttpClient) private readonly http: ShellyHttpClient,
    @Inject(ShellySessionService) private readonly sessions: ShellySessionService,
  ) {}

  /**
   * Asks who is there before each call: another Shelly that got the address must neither be restarted nor say whether
   * this one has a radio.
   */
  private async rpc(device: IdentifiedDevice, method: string, params: object = {}): Promise<unknown> {
    await this.sessions.assertHttpDevice(device);
    return this.credentials.withCredentials(device, (credentials: DeviceCredentials) =>
      this.http.postJson(`http://${device.ipAddress}/rpc/${method}`, params, {
        ...credentials,
        generation: device.generation,
      }),
    );
  }

  /** Null when the device has no Zigbee radio. Records the answer. */
  async config(device: IdentifiedDevice): Promise<{ enabled: boolean } | null> {
    if (device.generation < ZIGBEE_GENERATION) return null;
    try {
      const config = (await this.rpc(device, 'Zigbee.GetConfig')) as { enable?: unknown } | null;
      if (device.zigbeeRadio !== true) await this.registry.saveZigbeeRadio(device.id, true);
      return { enabled: config?.enable === true };
    } catch (error) {
      if (!(error instanceof ShellyHttpStatusError && error.status === 404)) throw error;
      if (device.zigbeeRadio !== false) await this.registry.saveZigbeeRadio(device.id, false);
      return null;
    }
  }

  /** `disabled`, `initializing`, `steering`, `joined` or `failed`, as the device says it. */
  async networkState(device: IdentifiedDevice): Promise<string | null> {
    const status = (await this.rpc(device, 'Zigbee.GetStatus')) as { network_state?: unknown } | null;
    return typeof status?.network_state === 'string' ? status.network_state : null;
  }

  /** Switches Zigbee on or off and restarts the device when it asks for that. */
  async setEnabled(device: IdentifiedDevice, enable: boolean): Promise<{ restarted: boolean }> {
    const answer = (await this.rpc(device, 'Zigbee.SetConfig', { config: { enable } })) as {
      restart_required?: unknown;
    } | null;
    if (answer?.restart_required !== true) return { restarted: false };
    await this.rpc(device, 'Shelly.Reboot');
    return { restarted: true };
  }

  async startSteering(device: IdentifiedDevice): Promise<void> {
    await this.rpc(device, 'Zigbee.StartNetworkSteering');
  }
}
