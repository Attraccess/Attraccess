// The PIN events and photos of PCs and iPads through the real gateway, HTTP routes, audit log and database, with as many
// API nodes as a test wants. Only the way messages get from one node to the other is a fake.
import { AuditLog, AuditPhoto, CompanionDevice, ResourceFlowNode, Setting } from '@attraccess/database-entities';
import { AuthenticatedRequest, DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import type { DataSource } from 'typeorm';
import { WebSocket } from 'ws';
import { AuditController } from '../../../audit/audit.controller';
import { AuditQueryService } from '../../../audit/audit-query.service';
import { AuditService } from '../../../audit/audit.service';
import { AuditPhotoCleanupService } from '../../../audit/photos/audit-photo-cleanup.service';
import { AUDIT_PHOTO_DIRECTORY, AuditPhotoFileStorage } from '../../../audit/photos/audit-photo-file-storage';
import { AUDIT_PHOTO_STORE } from '../../../audit/photos/audit-photo-store.port';
import { AuditPhotosService } from '../../../audit/photos/audit-photos.service';
import { AUDIT_RECORDER } from '../../../audit/recorder/audit-event';
import { ClusterService } from '../../../cluster/cluster.service';
import { createWsAdapter } from '../../../common/text-frame-ws-adapter';
import { createTestAuditMetrics } from '../audit/audit.test-fixture';
import { createPostgresAuditService } from '../audit/postgres-audit-service.test-fixture';
import { TypeOrmAuditPhotoStore } from '../audit/typeorm-audit-photo.store';
import { TypeOrmCompanionDeviceStore } from './typeorm-companion-device.store';
import { TypeOrmPinEventStore } from './typeorm-pin-event.store';
import { TypeOrmSettingsRows } from '../settings/typeorm-settings-rows';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import type { ScopedUnitOfWork } from '../../unit-of-work';
import { ResourceListVisibilityService } from '../../../resources/visibility/resource-list-visibility.service';
import { SettingsStoreService } from '../../../settings/settings-store.service';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { CompanionAuthHandler } from '../../../companion/companion-auth.handler';
import { CompanionConnectionLimits } from '../../../companion/companion-connection-limits';
import { CompanionDeviceManagementService } from '../../../companion/companion-device-management.service';
import { COMPANION_DEVICE_STORE } from '../../../companion/companion-device.port';
import { CompanionGatewayService } from '../../../companion/companion-gateway.service';
import { CompanionController } from '../../../companion/companion.controller';
import { CompanionGateway } from '../../../companion/companion.gateway';
import { CompanionService } from '../../../companion/companion.service';
import { CompanionIpadLocks } from '../../../companion/ipad-locks.service';
import { PIN_EVENT_STORE } from '../../../companion/pin/pin-event-store.port';
import { PinEventsService } from '../../../companion/pin/pin-events.service';
import { PinPhotoSettingsService } from '../../../companion/pin/pin-photo-settings.service';
import { PinPhotosController } from '../../../companion/pin/pin-photos.controller';
import { PinPhotosService } from '../../../companion/pin/pin-photos.service';

type Message = { event: string; data: Record<string, unknown> };

export async function until(done: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** The app on a PC or iPad, as far as the server sees it. */
export class PinClient {
  readonly messages: Message[] = [];
  id = 0;
  token = '';
  closeCode?: number;

  constructor(private readonly socket: WebSocket) {
    socket.on('message', (raw) => this.messages.push(JSON.parse(raw.toString())));
    socket.on('close', (code) => (this.closeCode = code));
  }

  send(event: string, data: unknown = {}): void {
    this.socket.send(JSON.stringify({ event, data }));
  }

  received(event: string): Record<string, unknown>[] {
    return this.messages.filter((message) => message.event === event).map(({ data }) => data);
  }

  async answer(event: string, matches: (data: Record<string, unknown>) => boolean = () => true) {
    await until(() => this.received(event).some(matches));
    return this.received(event).filter(matches).at(-1) as Record<string, unknown>;
  }

  /** Sends one event and returns what the server says to it. */
  async report(event: Record<string, unknown>) {
    const { id } = event;
    const before = this.received('COMPANION_PIN_EVENT_ANSWER').filter((answer) => answer.id === id).length;
    this.send('COMPANION_PIN_EVENT', event);
    await until(() => this.received('COMPANION_PIN_EVENT_ANSWER').filter((answer) => answer.id === id).length > before);
    return this.answer('COMPANION_PIN_EVENT_ANSWER', (answer) => answer.id === id);
  }

  async offerPhoto(eventId: string, camera: string, problem?: string) {
    const isIt = (answer: Record<string, unknown>) => answer.eventId === eventId && answer.camera === camera;
    const before = this.received('COMPANION_PIN_PHOTO_ANSWER').filter(isIt).length;
    this.send('COMPANION_PIN_PHOTO', { eventId, camera, ...(problem && { problem }) });
    await until(() => this.received('COMPANION_PIN_PHOTO_ANSWER').filter(isIt).length > before);
    return this.answer('COMPANION_PIN_PHOTO_ANSWER', isIt);
  }

  close(): void {
    this.socket.terminate();
  }
}

/** Made-up pictures only. `orientation` stands for all the metadata a camera writes. */
export const madeUpPhoto = (width = 1600, height = 1200): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: '#3366cc' } })
    .jpeg()
    .withExif({ IFD0: { Make: 'Made-up camera', Copyright: 'secret place' } })
    .toBuffer();

export const pinEvent = (kind: string, more: Record<string, unknown> = {}) => {
  const now = Date.now();
  return { id: randomUUID(), kind, succeeded: true, happenedAt: now, sentAt: now, ...more };
};
export const wrongPin = (more: Record<string, unknown> = {}) =>
  pinEvent('pin_entered', { succeeded: false, wrongTries: 1, ...more });
export const BOTH_CAMERAS = [{ camera: 'front' }, { camera: 'back' }];

/** Signs in user 7, with the permissions of the `x-test-permissions` header. */
const signIn = {
  canActivate: (context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.headers['x-test-user'] === undefined) throw new UnauthorizedException();
    request.user = {
      id: 7,
      authenticationMethod: 'session',
      effectivePermissions: new Set(String(request.headers['x-test-permissions'] ?? '').split(',')),
    } as unknown as AuthenticatedRequest['user'];
    return true;
  },
};

type BusHandler = (payload: unknown) => void | Promise<void>;

export interface PinNode {
  app: INestApplication;
  url: string;
  settings: SettingsStoreService;
  audit: AuditService;
}

export class PinAuditRig {
  readonly nodes: PinNode[] = [];
  private readonly buses: Map<string, BusHandler>[] = [];
  private readonly clients: PinClient[] = [];

  private constructor(
    readonly source: DataSource,
    readonly storageRoot: string,
  ) {}

  static async create(nodes = 1): Promise<PinAuditRig> {
    const rig = new PinAuditRig(await createTestDataSource(), await mkdtemp(join(tmpdir(), 'pin-audit-')));
    for (let node = 0; node < nodes; node += 1) rig.nodes.push(await rig.start());
    return rig;
  }

  private async start(): Promise<PinNode> {
    const { source, buses } = this;
    const transactions = new TransactionContextResolver(source, unitOfWorkFor(source) as ScopedUnitOfWork<never>);
    const settings = new SettingsStoreService(
      TypeOrmSettingsRows.forRepository(source.getRepository(Setting)),
      null as never,
    );
    const audit = createPostgresAuditService(source, settings, createTestAuditMetrics());
    const own = new Map<string, BusHandler>();
    buses.push(own);
    const cluster = {
      bus: {
        on: (type: string, handler: BusHandler) => own.set(type, handler),
        broadcast: async (type: string, payload: unknown) => {
          for (const bus of buses) if (bus !== own) await bus.get(type)?.(payload);
        },
      },
    };
    const module = await Test.createTestingModule({
      controllers: [AuditController, PinPhotosController, CompanionController],
      providers: [
        CompanionGateway,
        CompanionAuthHandler,
        CompanionGatewayService,
        CompanionIpadLocks,
        CompanionService,
        CompanionConnectionLimits,
        CompanionDeviceManagementService,
        PinEventsService,
        PinPhotosService,
        PinPhotoSettingsService,
        AuditQueryService,
        AuditPhotosService,
        AuditPhotoFileStorage,
        AuditPhotoCleanupService,
        { provide: AuditService, useValue: audit },
        { provide: AUDIT_RECORDER, useValue: audit },
        { provide: SettingsStoreService, useValue: settings },
        { provide: ClusterService, useValue: cluster },
        { provide: ConfigService, useValue: { get: () => ({ root: this.storageRoot }) } },
        { provide: ResourceListVisibilityService, useValue: {} },
        { provide: AUDIT_PHOTO_STORE, useValue: new TypeOrmAuditPhotoStore(transactions) },
        { provide: PIN_EVENT_STORE, useValue: new TypeOrmPinEventStore(transactions) },
        {
          provide: COMPANION_DEVICE_STORE,
          useValue: new TypeOrmCompanionDeviceStore(
            source.getRepository(CompanionDevice),
            source.getRepository(ResourceFlowNode),
          ),
        },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue(signIn)
      .compile();
    const app = module.createNestApplication({ logger: false });
    app.useWebSocketAdapter(createWsAdapter(app));
    await app.listen(0, '127.0.0.1');
    return { app, url: `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`, settings, audit };
  }

  async connect(node = this.nodes[0]): Promise<PinClient> {
    const socket = new WebSocket(`${node.url.replace('http', 'ws')}/api/companion/websocket`);
    const client = new PinClient(socket);
    this.clients.push(client);
    await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
    return client;
  }

  /** A new device that signed in. */
  async device(platform: 'ipados' | 'linux', node = this.nodes[0]): Promise<PinClient> {
    const client = await this.connect(node);
    client.send('COMPANION_REGISTER', { platform });
    const { id, token } = await client.answer('COMPANION_REGISTER_RESPONSE');
    Object.assign(client, { id, token });
    await this.signIn(client, platform);
    return client;
  }

  async signIn(client: PinClient, platform: string): Promise<Record<string, unknown>> {
    client.send('COMPANION_AUTHENTICATE', { id: client.id, token: client.token, platform });
    return client.answer('COMPANION_AUTHENTICATED');
  }

  /** The same device on a new connection. */
  async reconnect(device: PinClient, platform: 'ipados' | 'linux', node = this.nodes[0]): Promise<PinClient> {
    const client = await this.connect(node);
    Object.assign(client, { id: device.id, token: device.token });
    await this.signIn(client, platform);
    return client;
  }

  /** An iPad that takes photos after a wrong PIN. */
  async ipadWithPhotos(node = this.nodes[0]): Promise<PinClient> {
    const ipad = await this.device('ipados', node);
    ipad.send('COMPANION_PIN_PHOTOS_CHOICE', { photos: true });
    await ipad.answer('COMPANION_PIN_PHOTOS_CHANGED', ({ chosen }) => chosen === true);
    return ipad;
  }

  entries(action?: string): Promise<AuditLog[]> {
    return this.source.getRepository(AuditLog).find({ where: action ? { action } : {}, order: { id: 'ASC' } });
  }

  photos(): Promise<AuditPhoto[]> {
    return this.source.getRepository(AuditPhoto).find({ order: { camera: 'ASC' } });
  }

  files(): Promise<string[]> {
    return readdir(join(this.storageRoot, AUDIT_PHOTO_DIRECTORY)).catch(() => []);
  }

  /** As the settings page does it. */
  async set(key: string, value: unknown, node = this.nodes[0]): Promise<void> {
    await node.settings.setPlainSetting('audit', key, JSON.stringify(value));
    await node.app.get(PinPhotoSettingsService).auditSettingsChanged();
  }

  /** As somebody does it on the page of the iPad. */
  async setChoice(id: number, pinPhotos: boolean, node = this.nodes[0]): Promise<void> {
    const { status } = await this.change(id, { pinPhotos }, node);
    if (status !== 200) throw new Error(`choice refused: ${status}`);
  }

  change(id: number, changes: Record<string, unknown>, node = this.nodes[0]): Promise<Response> {
    return fetch(`${node.url}/companion-devices/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-test-user': '7', 'x-test-permissions': 'resources.update' },
      body: JSON.stringify(changes),
    });
  }

  upload(token: unknown, body: Buffer, { node = this.nodes[0], type = 'image/jpeg' } = {}): Promise<Response> {
    return fetch(`${node.url}/companion/pin-photos`, {
      method: 'POST',
      headers: { 'x-upload-token': String(token), 'content-type': type },
      body: new Uint8Array(body),
    });
  }

  view(
    path: string,
    { permissions = 'system.audit.read' as string | null, node = this.nodes[0] } = {},
  ): Promise<Response> {
    return fetch(`${node.url}/admin/audit-log${path}`, {
      headers: permissions === null ? {} : { 'x-test-user': '7', 'x-test-permissions': permissions },
    });
  }

  async close(): Promise<void> {
    this.clients.forEach((client) => client.close());
    for (const { app } of this.nodes) await app.close();
    await closeTestDataSource(this.source);
    await rm(this.storageRoot, { recursive: true, force: true });
  }
}
