// The plugin's services as Nest wires them, over storage in memory and fake Shellys on a network of their own: an
// address leads to a fake device or nowhere. All waits are short.
import { createInMemoryPluginStorage, type DeviceProvider, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { ShellyDeviceApiService } from '../communication/device-api.service';
import { ShellyHttpClient } from '../communication/http-client';
import { ShellyMqttApiService } from '../communication/mqtt-api.service';
import { ShellySessionService } from '../communication/session.service';
import { DeviceCredentialsService } from '../devices/credentials/service';
import { AddressClaims } from '../devices/discovery/address-claims';
import { ShellyProbeService } from '../devices/discovery/probe.service';
import { ShellyMqttService } from '../devices/mqtt/service';
import { DeviceRegistryService } from '../devices/registry/service';
import { shellyStorage } from '../devices/registry/storage';
import { ShellyActionService } from '../provider/action.service';
import { ShellyContactService } from '../provider/contact.service';
import { ShellyHealthBook } from '../provider/health';
import { ShellyDeviceProvider } from '../provider/provider.service';
import { ShellyWatcherFactory } from '../provider/watchers';
import { ShellyZigbeeController } from '../zigbee/controller';
import { ShellyZigbeeService } from '../zigbee/service';
import { fetchVia, type FakeShelly } from './fake-shelly.test-utils';

export const ADDRESS = '192.0.2.7';

export class ShellyRig {
  /** Which fake device answers at which address. */
  readonly network: Record<string, FakeShelly> = {};
  readonly storage = createInMemoryPluginStorage(shellyStorage);
  readonly registration = { setReady: jest.fn(), changed: jest.fn(), unregister: jest.fn() };
  readonly warn = jest.fn();
  offered: DeviceProvider | null = null;
  readonly context = {
    storage: this.storage.storage,
    persistence: this.storage.persistence,
    logger: { warn: this.warn },
    secrets: {
      encrypt: (plain: string) => `enc(${plain})`,
      decrypt: (cipher: string) => {
        if (!cipher.startsWith('enc(')) throw new Error('bad tag');
        return cipher.slice(4, -1);
      },
    },
    devices: {
      register: (provider: DeviceProvider) => {
        this.offered = provider;
        return this.registration;
      },
    },
  } as unknown as PluginContext;
  readonly registry = new DeviceRegistryService(this.context);
  readonly http = new ShellyHttpClient();
  readonly deviceApi = new ShellyDeviceApiService(this.http);
  readonly credentials = new DeviceCredentialsService(this.context, this.registry, this.deviceApi);
  readonly sessions = new ShellySessionService(this.http);
  readonly health = new ShellyHealthBook();
  readonly probe = new ShellyProbeService();
  readonly claims = new AddressClaims(this.context, this.registry, this.probe);
  readonly zigbee = new ShellyZigbeeService(this.registry, this.credentials, this.http, this.sessions);
  readonly contacts = new ShellyContactService(
    this.context,
    this.registry,
    this.probe,
    this.credentials,
    this.sessions,
    this.health,
    this.claims,
    this.zigbee,
  );
  readonly watchers = new ShellyWatcherFactory(this.context, this.credentials, this.sessions, this.deviceApi);
  readonly actions = new ShellyActionService(this.registry, this.credentials, this.sessions);
  readonly mqtt = new ShellyMqttService(
    this.context,
    this.registry,
    this.credentials,
    new ShellyMqttApiService(this.http),
  );
  readonly provider = new ShellyDeviceProvider(
    this.context,
    this.registry,
    this.credentials,
    this.sessions,
    this.contacts,
    this.health,
    this.watchers,
    this.actions,
    this.mqtt,
  );
  readonly zigbeeController = new ShellyZigbeeController(this.registry, this.zigbee);
  private readonly realFetch = global.fetch;

  constructor() {
    global.fetch = fetchVia(this.network);
    this.sessions.rpcUrl = (address) => this.network[address]?.rpcUrl ?? 'ws://127.0.0.1:1/rpc';
    this.watchers.pollMs = 10;
    this.watchers.timing = { heartbeatMs: 40, retryMinMs: 10 };
  }

  /** Registers a fake device at an address, as a search does, and finds out what it has. */
  async add(fake: FakeShelly, { ipAddress = ADDRESS, name = 'Saw', contact = true } = {}) {
    this.network[ipAddress] = fake;
    const { device } = await this.registry.register({
      name,
      ipAddress,
      hardwareId: fake.mac,
      generation: fake.generation,
      model: fake.model,
      authState: fake.password === null ? 'none' : 'required',
      lastProbeAt: null,
      lastProbeError: null,
    });
    if (contact) await this.contacts.contact(device);
    return device;
  }

  /** The device loses its network. */
  cutOff(ipAddress = ADDRESS): FakeShelly {
    const fake = this.network[ipAddress];
    delete this.network[ipAddress];
    fake.disconnectAll();
    return fake;
  }

  stop(): void {
    this.provider.onModuleDestroy();
    this.contacts.onModuleDestroy();
    global.fetch = this.realFetch;
  }
}
