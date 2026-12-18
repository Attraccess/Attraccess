// The services of HTTP and MQTT devices as the API wires them, with the database, the broker and the audit log in memory.
import {
  CustomDeviceDefinitionSchema,
  type CustomDeviceDefinitionInput,
  type CustomDeviceKind,
} from '@attraccess/application-models';
import { ConfigService } from '@nestjs/config';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { AuditRecorder } from '../../../audit/recorder/audit-event';
import { EncryptionService } from '../../../encryption/encryption.service';
import { MqttServerUpdateChecks } from '../../../mqtt/mqtt-server-update-checks';
import type { MqttServerStore } from '../../../mqtt/mqtt-server-store.port';
import { DeviceProviderRegistry } from '../../provider-registry.service';
import { CustomDeviceActionsService } from '../actions/custom-device-actions.service';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import { CustomDeviceProvider } from '../custom-device.provider';
import { CustomDeviceService } from '../custom-device.service';
import { CustomDeviceDiscoveryService } from '../discovery/custom-device-discovery.service';
import { customDeviceProviderOf } from '../custom-device-providers';
import { HttpPollsService } from '../http/http-polls.service';
import { MqttExchangeService } from '../mqtt/mqtt-exchange.service';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { CustomDeviceTrialService } from '../trial/custom-device-trial.service';
import { FakeCustomDeviceStore } from './fake-custom-device.store.test-fixture';
import { FakeMqttBroker } from './fake-mqtt-broker.test-fixture';

export const ACTOR = { id: 1, authenticationMethod: 'session' } as const;
export const BROKER = 1;

export class CustomDeviceRig {
  readonly store = new FakeCustomDeviceStore();
  readonly recorded: Parameters<AuditRecorder['record']>[0][] = [];
  readonly encryption = new EncryptionService({
    get: () => ({ AUTH_SESSION_SECRET: 'a secret of this test' }),
  } as unknown as ConfigService);
  readonly serverChecks = new MqttServerUpdateChecks();
  readonly registry = new DeviceProviderRegistry();
  readonly topics: MqttTopicsService;
  readonly polls = new HttpPollsService();
  readonly devices: CustomDeviceService;
  readonly actions: CustomDeviceActionsService;
  /** The providers as the API has them, under the keys `http` and `mqtt` of `registry`. */
  readonly http: CustomDeviceProvider;
  readonly mqtt: CustomDeviceProvider;
  readonly trials: CustomDeviceTrialService;
  readonly discovery: CustomDeviceDiscoveryService;
  /** The MQTT servers that exist. */
  readonly serverRecords = [{ id: BROKER, name: 'Workshop broker' }];

  constructor(readonly broker = new FakeMqttBroker(BROKER)) {
    this.topics = broker.topics();
    // A poll interval of 5 seconds takes 20 ms.
    this.polls.secondMs = 4;
    const audit = new CustomDeviceAuditService({
      record: async (event: (typeof this.recorded)[number]) => void this.recorded.push(event),
    } as unknown as AuditRecorder);
    const servers = {
      findExistingServerIds: async (ids: number[]) =>
        new Set(ids.filter((id) => this.serverRecords.some((server) => server.id === id))),
      findServer: async (id: number) => this.serverRecords.find((server) => server.id === id) ?? null,
      listServers: async () => this.serverRecords,
    } as unknown as MqttServerStore;
    this.devices = new CustomDeviceService(this.store, servers, this.encryption, this.serverChecks, audit);
    this.devices.onModuleInit();
    const exchange = new MqttExchangeService(this.broker.service, this.broker.events);
    this.actions = new CustomDeviceActionsService(exchange, this.encryption);
    const parts = [this.devices, this.actions, this.topics, this.polls, this.encryption] as const;
    this.http = customDeviceProviderOf('http', this.registry, ...parts);
    this.mqtt = customDeviceProviderOf('mqtt', this.registry, ...parts);
    this.http.onModuleInit();
    this.mqtt.onModuleInit();
    this.trials = new CustomDeviceTrialService(
      this.devices,
      this.actions,
      this.topics,
      this.broker.service,
      this.encryption,
      audit,
    );
    this.discovery = new CustomDeviceDiscoveryService(this.devices, this.broker.service, this.topics, servers);
    this.discovery.listenMs = 30;
  }

  /** Adds a device; the kind is MQTT when the definition has an MQTT connection and HTTP otherwise. */
  async add(definition: CustomDeviceDefinitionInput, name = 'Laser', kind?: CustomDeviceKind): Promise<string> {
    const isMqtt = (definition.connections ?? []).some((connection) => connection.kind === 'mqtt');
    const body = { name, definition: definition as Record<string, unknown> };
    return (await this.devices.create(kind ?? (isMqtt ? 'mqtt' : 'http'), body, ACTOR)).id;
  }

  /**
   * Stores a definition as it is, without the checks of its kind: for the parts that still work with devices that
   * have HTTP and MQTT sources, such as the observation, and for what a migration left.
   */
  async addUnchecked(
    definition: CustomDeviceDefinitionInput,
    name = 'Laser',
    kind: CustomDeviceKind = 'mqtt',
  ): Promise<string> {
    const id = randomUUID();
    await this.store.create(id, { kind, name, definition: CustomDeviceDefinitionSchema.parse(definition) });
    return id;
  }

  /** The provider of the devices of a kind. */
  providerOf(kind: CustomDeviceKind): CustomDeviceProvider {
    return kind === 'http' ? this.http : this.mqtt;
  }

  /** The provider of a device that was added. */
  async providerFor(deviceId: string): Promise<CustomDeviceProvider> {
    const record = await this.store.find(deviceId);
    if (!record) throw new Error(`There is no device ${deviceId}.`);
    return this.providerOf(record.kind);
  }

  stop(): void {
    this.http.onModuleDestroy();
    this.mqtt.onModuleDestroy();
    this.polls.onModuleDestroy();
    this.topics.onModuleDestroy();
  }
}

export interface ReceivedRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

/** A device with an HTTP address on this computer. */
export class FakeHttpDevice {
  readonly requests: ReceivedRequest[] = [];
  answer: (request: ReceivedRequest, response: ServerResponse) => void = (_request, response) => response.end();
  private server: Server | null = null;
  private port = 0;

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async start(): Promise<this> {
    const server = createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk) => chunks.push(chunk));
      incoming.on('end', () => {
        const { method = '', url = '', headers } = incoming;
        const request = { method, url, headers, body: Buffer.concat(chunks).toString() };
        this.requests.push(request);
        this.answer(request, response);
      });
    });
    await new Promise<void>((resolve) => server.listen(this.port, '127.0.0.1', resolve));
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
    return this;
  }

  async stop(): Promise<void> {
    const { server } = this;
    this.server = null;
    if (!server) return;
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }
}
