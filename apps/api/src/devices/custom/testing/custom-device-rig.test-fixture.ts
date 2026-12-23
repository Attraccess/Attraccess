// The services of HTTP and MQTT devices as the API wires them, with the database, the broker and the audit log in memory.
import {
  HttpDeviceDefinitionSchema,
  MqttDeviceDefinitionSchema,
  type HttpDeviceDefinitionInput,
  type MqttDeviceDefinitionInput,
} from '@attraccess/application-models';
import { ConfigService } from '@nestjs/config';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { AuditRecorder } from '../../../audit/recorder/audit-event';
import { EncryptionService } from '../../../encryption/encryption.service';
import { MqttServerUpdateChecks } from '../../../mqtt/mqtt-server-update-checks';
import type { MqttServerStore } from '../../../mqtt/mqtt-server-store.port';
import { testPictures } from '../../pictures/device-picture.test-fixture';
import { MqttDevicePictureLookupService } from '../discovery/mqtt-device-picture-lookup.service';
import { DeviceProviderRegistry } from '../../provider-registry.service';
import { HttpDeviceActionsService } from '../actions/http-device-actions.service';
import { MqttDeviceActionsService } from '../actions/mqtt-device-actions.service';
import { CustomDeviceAuditService } from '../custom-device-audit.service';
import { MqttDeviceDiscoveryService } from '../discovery/mqtt-device-discovery.service';
import { HttpDeviceProvider } from '../http-device.provider';
import { HttpDeviceService } from '../http-device.service';
import { HttpPollsService } from '../http/http-polls.service';
import { MqttDeviceProvider } from '../mqtt-device.provider';
import { MqttDeviceService } from '../mqtt-device.service';
import { MqttExchangeService } from '../mqtt/mqtt-exchange.service';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { HttpDeviceTrialService } from '../trial/http-device-trial.service';
import { MqttDeviceTrialService } from '../trial/mqtt-device-trial.service';
import { FakeHttpDeviceStore, FakeMqttDeviceStore } from './fake-device.store.test-fixture';
import { FakeMqttBroker } from './fake-mqtt-broker.test-fixture';

export const ACTOR = { id: 1, authenticationMethod: 'session' } as const;
export const BROKER = 1;

export class CustomDeviceRig {
  readonly httpStore = new FakeHttpDeviceStore();
  readonly mqttStore = new FakeMqttDeviceStore();
  readonly recorded: Parameters<AuditRecorder['record']>[0][] = [];
  readonly encryption = new EncryptionService({
    get: () => ({ AUTH_SESSION_SECRET: 'a secret of this test' }),
  } as unknown as ConfigService);
  readonly serverChecks = new MqttServerUpdateChecks();
  readonly registry = new DeviceProviderRegistry();
  readonly pictures: ReturnType<typeof testPictures>;
  readonly pictureLookup: MqttDevicePictureLookupService;
  readonly topics: MqttTopicsService;
  readonly polls = new HttpPollsService();
  readonly httpDevices: HttpDeviceService;
  readonly mqttDevices: MqttDeviceService;
  readonly httpActions: HttpDeviceActionsService;
  readonly mqttActions: MqttDeviceActionsService;
  /** The providers as the API has them, under the keys `http` and `mqtt` of `registry`. */
  readonly http: HttpDeviceProvider;
  readonly mqtt: MqttDeviceProvider;
  readonly httpTrials: HttpDeviceTrialService;
  readonly mqttTrials: MqttDeviceTrialService;
  readonly discovery: MqttDeviceDiscoveryService;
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
    this.httpDevices = new HttpDeviceService(this.httpStore, this.encryption, audit);
    this.mqttDevices = new MqttDeviceService(this.mqttStore, servers, this.serverChecks, audit);
    this.mqttDevices.onModuleInit();
    const exchange = new MqttExchangeService(this.broker.service, this.broker.events);
    this.httpActions = new HttpDeviceActionsService(this.encryption);
    this.mqttActions = new MqttDeviceActionsService(exchange);
    this.http = new HttpDeviceProvider(this.registry, this.httpDevices, this.httpActions, this.polls, this.encryption);
    this.mqtt = new MqttDeviceProvider(this.registry, this.mqttDevices, this.mqttActions, this.topics);
    this.http.onModuleInit();
    this.mqtt.onModuleInit();
    this.httpTrials = new HttpDeviceTrialService(this.httpDevices, this.httpActions, this.encryption, audit);
    this.mqttTrials = new MqttDeviceTrialService(
      this.mqttDevices,
      this.mqttActions,
      this.topics,
      this.broker.service,
      audit,
    );
    this.pictures = testPictures(this.registry);
    // The MQTT provider is the real one: no test asks zigbee2mqtt.io.
    this.pictures.downloads.allowed = false;
    this.pictureLookup = new MqttDevicePictureLookupService(this.mqttDevices, this.broker.service, this.topics);
    this.pictureLookup.listenMs = 30;
    this.discovery = new MqttDeviceDiscoveryService(
      this.mqttDevices,
      this.broker.service,
      this.topics,
      this.pictureLookup,
      this.pictures.service,
      servers,
    );
    this.discovery.listenMs = 30;
  }

  /** Adds an HTTP device through the service, with all its checks. */
  async addHttp(definition: HttpDeviceDefinitionInput, name = 'Laser'): Promise<string> {
    return (await this.httpDevices.create(name, definition, ACTOR)).id;
  }

  /** Adds an MQTT device through the service, with all its checks. */
  async addMqtt(definition: MqttDeviceDefinitionInput, name = 'Laser'): Promise<string> {
    return (await this.mqttDevices.create(name, definition, ACTOR)).id;
  }

  /** Stores a definition as it is, without the checks of the service, such as what a migration left. */
  async addHttpUnchecked(definition: HttpDeviceDefinitionInput, name = 'Laser'): Promise<string> {
    const id = randomUUID();
    await this.httpStore.create(id, { name, definition: HttpDeviceDefinitionSchema.parse(definition) });
    return id;
  }

  /** Stores a definition as it is, without the checks of the service (a server that does not exist, for example). */
  async addMqttUnchecked(definition: MqttDeviceDefinitionInput, name = 'Laser'): Promise<string> {
    const id = randomUUID();
    await this.mqttStore.create(id, { name, definition: MqttDeviceDefinitionSchema.parse(definition) });
    return id;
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
