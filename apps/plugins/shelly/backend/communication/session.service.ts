// A short conversation with one Shelly: who is it, then its status or one action. The first answer needs no password
// and is checked before anything else is said, so neither a password nor an action ever goes to another device that
// got the address.
import { Inject, Injectable } from '@nestjs/common';
import { ADDRESS_UNKNOWN, assertSameDevice, isUnknownAddress } from '../devices/identity';
import type { ActionKey, ShellyComponent } from '../state/component';
import { httpCommand, rpcCommand } from './commands';
import { ShellyHttpClient, ShellyNetworkError, type DeviceCredentials } from './http-client';
import { ShellyRpcSocket, shellyRpcUrl, type RpcSocketHandlers } from './rpc-socket';

/** For each step: connecting, asking who it is, and the request itself. */
export const STEP_TIMEOUT_MS = 4000;

export interface SessionDevice {
  ipAddress: string;
  generation: number;
  model: string | null;
  hardwareId: string | null;
}

export interface ShellySession {
  status(): Promise<unknown>;
  /** Sent once; whatever comes back or not, it is never repeated. */
  act(component: ShellyComponent, action: ActionKey, value: unknown): Promise<unknown>;
}

const SILENT: RpcSocketHandlers = { onNotification: () => undefined, onClose: () => undefined };

@Injectable()
export class ShellySessionService {
  /** Where a device's RPC channel is; replaceable in tests. */
  rpcUrl: (ipAddress: string) => string = shellyRpcUrl;

  constructor(@Inject(ShellyHttpClient) private readonly http: ShellyHttpClient) {}

  async use<T>(
    device: SessionDevice,
    credentials: DeviceCredentials,
    work: (session: ShellySession) => Promise<T>,
    timeoutMs = STEP_TIMEOUT_MS,
  ): Promise<T> {
    if (device.generation === 1) return work(await this.openHttp(device, credentials, timeoutMs));
    const socket = await this.openSocket(device, credentials, SILENT, timeoutMs);
    try {
      return await work({
        status: () => socket.call('Shelly.GetStatus'),
        act: (component, action, value) => {
          const { method, params } = rpcCommand(component, action, value);
          return socket.call(method, params);
        },
      });
    } finally {
      socket.close();
    }
  }

  private async openHttp(
    device: SessionDevice,
    credentials: DeviceCredentials,
    timeoutMs: number,
  ): Promise<ShellySession> {
    await this.assertHttpDevice(device, timeoutMs);
    const auth = { ...credentials, generation: device.generation };
    const get = (path: string) => this.http.getJson(`http://${device.ipAddress}${path}`, auth, { timeoutMs });
    return {
      status: () => get('/status'),
      act: (component, action, value) => get(httpCommand(device.model, component, action, value)),
    };
  }

  /** Throws unless the device itself answers at its address. */
  async assertHttpDevice(device: SessionDevice, timeoutMs = STEP_TIMEOUT_MS): Promise<void> {
    this.assertAddress(device);
    assertSameDevice(await this.http.getJson(`http://${device.ipAddress}/shelly`, {}, { timeoutMs }), device);
  }

  /** An open RPC channel of the device itself. `opening` gets the socket before it connects, to end it early. */
  async openSocket(
    device: SessionDevice,
    credentials: DeviceCredentials,
    handlers: RpcSocketHandlers,
    timeoutMs = STEP_TIMEOUT_MS,
    opening: (socket: ShellyRpcSocket) => void = () => undefined,
  ): Promise<ShellyRpcSocket> {
    this.assertAddress(device);
    const socket = new ShellyRpcSocket(this.rpcUrl(device.ipAddress), credentials, handlers, timeoutMs);
    opening(socket);
    try {
      await socket.connect();
      assertSameDevice(await socket.call('Shelly.GetDeviceInfo'), device);
      return socket;
    } catch (error) {
      socket.close();
      throw error;
    }
  }

  private assertAddress({ ipAddress }: SessionDevice): void {
    if (isUnknownAddress(ipAddress)) {
      throw new ShellyNetworkError(ADDRESS_UNKNOWN, {
        sent: false,
      });
    }
  }
}
