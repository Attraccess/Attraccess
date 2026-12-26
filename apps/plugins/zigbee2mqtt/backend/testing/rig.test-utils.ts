// The plugin's services as Nest wires them, over storage and brokers in memory and a fake Zigbee2MQTT. Short waits.
import { createInMemoryPluginStorage, type DeviceProvider, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { BridgesService } from '../bridge/bridges.service';
import { DEFAULT_TIMINGS, type Timings } from '../bridge/timings';
import { Zigbee2MqttDeviceProvider } from '../provider/provider.service';
import { zigbeeStorage } from '../storage';
import { FakeBroker } from './fake-broker.test-utils';
import { FakeZ2m } from './fake-z2m.test-utils';

export const TEST_TIMINGS: Timings = {
  ...DEFAULT_TIMINGS,
  answerMs: 100,
  settleMs: 40,
  requestMs: 500,
  retryMs: 20,
  discoveryMs: 30,
  discoveryConnectMs: 100,
  readQuietMs: 20,
  actionShare: 0.05,
};

export async function until(check: () => unknown, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (check() !== false) return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
    }
    if (Date.now() > deadline) throw new Error('condition was not reached');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

export const pause = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));

export class Zigbee2MqttRig {
  readonly broker = new FakeBroker();
  readonly z2m = new FakeZ2m(this.broker);
  readonly storage = createInMemoryPluginStorage(zigbeeStorage);
  readonly registration = { setReady: jest.fn(), changed: jest.fn(), unregister: jest.fn() };
  readonly warn = jest.fn();
  readonly context = {
    storage: this.storage.storage,
    persistence: this.storage.persistence,
    logger: { warn: this.warn, error: this.warn, log: jest.fn() },
    mqtt: this.broker,
    getMqttServerConfig: async (id: number) => (id < 10 ? { id, name: `Server ${id}` } : null),
    devices: { register: (_provider: DeviceProvider) => this.registration },
  } as unknown as PluginContext;
  bridges = new BridgesService(this.context, TEST_TIMINGS);
  provider = new Zigbee2MqttDeviceProvider(this.context, this.bridges);

  /** Starts the plugin with one connection to the fake installation, which is online. */
  async start(): Promise<void> {
    await this.bridges.onModuleInit();
    this.provider.onModuleInit();
    this.z2m.online();
    await this.bridges.create({ mqttServerId: 1, baseTopic: 'zigbee2mqtt' });
    await until(() => this.connection.online && this.connection.inventory !== null);
    await pause(TEST_TIMINGS.settleMs + 10);
  }

  get connection() {
    return this.bridges.all()[0];
  }

  /** As after a restart of the API: the same storage and brokers, new services. */
  async restart(): Promise<void> {
    await this.shutDown();
    this.bridges = new BridgesService(this.context, TEST_TIMINGS);
    this.provider = new Zigbee2MqttDeviceProvider(this.context, this.bridges);
    await this.bridges.onModuleInit();
    this.provider.onModuleInit();
  }

  private async shutDown(): Promise<void> {
    this.provider.onModuleDestroy();
    await this.bridges.onModuleDestroy();
    await pause(10);
  }

  async stop(): Promise<void> {
    await this.shutDown();
    this.z2m.close();
  }
}
