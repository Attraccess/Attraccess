// The plugin's real services over the SDK's in-memory storage, a scripted host and printers the test drives.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createInMemoryPluginStorage,
  SystemEvent,
  type InMemoryPluginStorage,
  type PluginAccessPrincipal,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { PrinterQueries } from '../api/queries.service';
import { PrinterAudit, type PrinterActor } from '../audit';
import { PrinterCamera } from '../camera.service';
import { PrinterAccess } from '../control/access.service';
import { PrinterControl } from '../control/control.service';
import { DRIVERS } from '../drivers/registry';
import type { PrinterDriver } from '../drivers/contract';
import { PrinterFiles } from '../files/file.service';
import { PrinterNotifier } from '../notifications/notifier';
import { SlicerClient } from '../slicer/client';
import { SlicingData } from '../slicer/data.service';
import { SlicePlates } from '../slicer/plate.service';
import { FileReadiness } from '../slicer/readiness.service';
import { SlicerProfiles } from '../slicer/profiles.service';
import { SliceProjects } from '../slicer/projects.service';
import { SliceQueue } from '../slicer/queue.service';
import { SlicerSettings } from '../slicer/settings.service';
import { Slicing } from '../slicer/slice.service';
import { PrinterAdmin } from '../printers/admin.service';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterErrorTexts } from '../printers/error-texts.service';
import { PrinterHealth } from '../printers/health.service';
import { PrinterStore } from '../printers/store';
import { PrinterCounters } from '../prints/counters';
import { PrinterHousekeeping } from '../prints/housekeeping.service';
import { PrintRecorder } from '../prints/recorder.service';
import { PrinterDeviceProvider } from '../provider/provider.service';
import { printersStorage } from '../storage';
import { FakeBrand } from './fake-brand.test-utils';

export const actor = (id: number): PrinterActor => ({ id, authenticationMethod: 'session' });

interface Session {
  usageId: number;
  resourceId: number;
  userId: number;
  startTime: Date;
}

export class HostState {
  readonly managers = new Set<number>();
  readonly maintainers = new Map<number, Set<number>>();
  /** resourceId -> users who may start it. */
  readonly starters = new Map<number, Set<number>>();
  /** Resources whose sessions need a supervisor. */
  supervised = new Set<number>();
  readonly hidden = new Set<number>();
  /** Users who may not see who uses a machine. */
  readonly noAttribution = new Set<number>();
  sessions: Session[] = [];
  readonly resources = new Set([1, 2]);
  introducers = [50];
  now = new Date('2026-06-01T08:00:00.000Z');
}

export interface RigOptions {
  /** A second API instance on the storage and printers of another rig. */
  share?: PrinterRig;
  /** The brand of its printers; Moonraker when left out. */
  driver?: PrinterDriver['id'];
}

export class PrinterRig {
  readonly memory: InMemoryPluginStorage;
  readonly brand: FakeBrand;
  readonly host: HostState;
  readonly context: PluginContext;
  readonly audit = { record: jest.fn(async () => ({ status: 'recorded' as const })) };
  readonly dispatch = jest.fn(async (_request: unknown) => undefined);
  /** `resourceId:key` and reason of what blocks a machine. */
  readonly health: Map<string, string>;
  private readonly handlers = new Map<string, Set<(payload: never) => unknown>>();

  readonly store: PrinterStore;
  readonly errorTexts: PrinterErrorTexts;
  readonly connections: PrinterConnections;
  readonly notifier: PrinterNotifier;
  readonly recorder: PrintRecorder;
  readonly counters: PrinterCounters;
  readonly printerHealth: PrinterHealth;
  readonly files: PrinterFiles;
  readonly housekeeping: PrinterHousekeeping;
  readonly access: PrinterAccess;
  readonly control: PrinterControl;
  readonly camera: PrinterCamera;
  readonly admin: PrinterAdmin;
  readonly slicerSettings: SlicerSettings;
  readonly slicerClient: SlicerClient;
  readonly slicerProfiles: SlicerProfiles;
  readonly sliceProjects: SliceProjects;
  readonly slicing: Slicing;
  readonly slicePlates: SlicePlates;
  readonly readiness: FileReadiness;
  readonly sliceQueue: SliceQueue;
  readonly slicingData: SlicingData;
  readonly queries: PrinterQueries;
  readonly provider: PrinterDeviceProvider;
  private readonly share: PrinterRig | undefined;
  private folder: string | null = null;
  private original: PrinterDriver[] = [];

  constructor(options: RigOptions = {}) {
    this.memory = options.share?.memory ?? createInMemoryPluginStorage(printersStorage);
    this.brand = options.share?.brand ?? new FakeBrand(options.driver);
    this.host = options.share?.host ?? new HostState();
    this.health = options.share?.health ?? new Map();
    this.share = options.share;
    this.context = this.createContext();
    const clock = () => this.now;
    this.store = new PrinterStore(this.context);
    this.errorTexts = new PrinterErrorTexts(this.context, this.store, clock);
    this.connections = new PrinterConnections(this.context, this.store, this.errorTexts);
    // Tests see every change at once.
    this.connections.quietMs = 0;
    const audit = new PrinterAudit(this.context);
    this.notifier = new PrinterNotifier(this.context);
    this.recorder = new PrintRecorder(this.context, this.store, this.connections, this.notifier, clock);
    this.counters = new PrinterCounters(this.context, this.store);
    this.printerHealth = new PrinterHealth(this.context, this.store, this.connections);
    this.readiness = new FileReadiness(this.store);
    this.files = new PrinterFiles(this.context, this.store, this.readiness);
    this.housekeeping = new PrinterHousekeeping(this.context, this.store, this.files, clock);
    this.access = new PrinterAccess(this.context);
    this.control = new PrinterControl(
      this.context,
      this.store,
      this.connections,
      this.access,
      this.files,
      audit,
      this.notifier,
      clock,
    );
    this.camera = new PrinterCamera(this.connections, clock);
    this.slicerSettings = new SlicerSettings(this.context, this.store);
    this.slicerClient = new SlicerClient(this.slicerSettings);
    this.slicerProfiles = new SlicerProfiles(this.store, this.slicerClient, clock);
    this.sliceProjects = new SliceProjects(this.context, this.store, this.slicerSettings, clock);
    this.slicePlates = new SlicePlates(this.store, this.sliceProjects, this.readiness, this.connections, clock);
    this.slicing = new Slicing(
      this.store,
      this.connections,
      this.sliceProjects,
      this.slicePlates,
      this.readiness,
      this.slicerProfiles,
      this.slicerSettings,
      this.slicerClient,
    );
    this.sliceQueue = new SliceQueue(
      this.context,
      this.store,
      this.slicerSettings,
      this.sliceProjects,
      this.slicing,
      this.files,
      clock,
    );
    this.slicingData = new SlicingData(
      this.context,
      this.slicerSettings,
      this.sliceProjects,
      this.sliceQueue,
      this.files,
      clock,
    );
    this.admin = new PrinterAdmin(
      this.context,
      this.store,
      this.connections,
      this.printerHealth,
      this.files,
      audit,
      this.slicingData,
    );
    this.queries = new PrinterQueries(this.context, this.store, this.connections, this.access, this.control, clock);
    this.provider = new PrinterDeviceProvider(
      this.context,
      this.store,
      this.connections,
      this.admin,
      this.counters,
      this.recorder,
      clock,
    );
  }

  /** One time for all API instances. */
  get now(): Date {
    return this.host.now;
  }

  set now(value: Date) {
    this.host.now = value;
  }

  async start(): Promise<this> {
    if (!DRIVERS.includes(this.brand.driver)) {
      this.original = [...DRIVERS];
      (DRIVERS as PrinterDriver[]).splice(0, DRIVERS.length, this.brand.driver);
    }
    // API instances of one Attraccess share their storage.
    if (this.share) this.files.folder = this.share.files.folder;
    else this.files.folder = this.folder = await mkdtemp(join(tmpdir(), 'printers-rig-'));
    this.sliceProjects.folder = join(this.files.folder, 'models');
    this.provider.onModuleInit();
    this.recorder.onModuleInit();
    this.printerHealth.onModuleInit();
    await this.connections.onApplicationBootstrap();
    await this.printerHealth.onApplicationBootstrap();
    this.provider.onApplicationBootstrap();
    return this;
  }

  async stop(): Promise<void> {
    await this.sliceQueue.onModuleDestroy();
    this.provider.onModuleDestroy();
    this.recorder.onModuleDestroy();
    this.printerHealth.onModuleDestroy();
    await this.connections.onModuleDestroy();
    if (this.original.length) (DRIVERS as PrinterDriver[]).splice(0, DRIVERS.length, ...this.original);
    if (this.folder) await rm(this.folder, { recursive: true, force: true });
  }

  /** A stored printer with its connection; assigned to `resourceId` when given. */
  async addPrinter(host = 'printer.local', resourceId: number | null = 1) {
    const printer = await this.admin.add(actor(1), { driver: this.brand.driver.id, host, name: host });
    if (resourceId !== null) await this.admin.settings(actor(1), printer.id, { resourceId });
    await this.connections.sync(printer.id);
    return { id: printer.id, device: this.brand.device(host) };
  }

  /** Waits until everything the printers said is stored. */
  async settle(printerId: number): Promise<void> {
    for (let round = 0; round < 3; round++) {
      await this.recorder.idle(printerId);
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  passes(seconds: number): void {
    this.now = new Date(this.now.getTime() + seconds * 1000);
  }

  startSession(userId: number, resourceId = 1, usageId = 100 + userId): number {
    this.host.sessions.push({ usageId, userId, resourceId, startTime: this.now });
    for (const handler of this.handlers.get(SystemEvent.RESOURCE_USAGE_SESSION_STARTED) ?? [])
      void handler({ resourceId, usageId, userId } as never);
    return usageId;
  }

  /** A system event of the host, as the plugin hears it. */
  emit(event: SystemEvent, payload: object): void {
    for (const handler of this.handlers.get(event) ?? []) void handler(payload as never);
  }

  endSessions(resourceId = 1): void {
    this.host.sessions = this.host.sessions.filter((session) => session.resourceId !== resourceId);
  }

  private createContext(): PluginContext {
    const host = this.host;
    const idOf = (subject: PluginAccessPrincipal) => (typeof subject === 'number' ? subject : subject.id);
    return {
      storage: this.memory.storage,
      persistence: this.memory.persistence,
      secrets: {
        encrypt: (text: string) => `enc:${Buffer.from(text).toString('base64')}`,
        decrypt: (text: string) => Buffer.from(text.slice(4), 'base64').toString(),
      },
      logger: { debug: () => undefined, log: () => undefined, warn: () => undefined, error: () => undefined },
      audit: this.audit,
      notifications: { dispatch: this.dispatch },
      devices: {
        register: () => ({ changed: () => undefined, setReady: () => undefined, unregister: () => undefined }),
      },
      readerUi: { invalidate: () => undefined },
      resourceHealth: {
        report: async (entry: { resourceId: number; key: string; reason?: string }) =>
          void this.health.set(`${entry.resourceId}:${entry.key}`, entry.reason ?? ''),
        clear: async (resourceId: number, key: string) => void this.health.delete(`${resourceId}:${key}`),
        list: async () =>
          [...this.health].map(([entry, reason]) => {
            const [resourceId, key] = entry.split(':');
            return { resourceId: Number(resourceId), key, status: 'unhealthy', reason };
          }),
      },
      onEvent: (event: string, handler: (payload: never) => unknown) => {
        const set = this.handlers.get(event) ?? new Set();
        this.handlers.set(event, set.add(handler));
        return { off: () => set.delete(handler) };
      },
      hostData: {
        users: {
          getDisplayNames: async (ids: number[]) => new Map(ids.map((id) => [id, `user${id}`])),
          listIdsWithAnyPermission: async () => [...host.managers],
          getLocales: async (ids: number[]) => new Map(ids.map((id) => [id, 'en'])),
        },
        resources: {
          get: async (id: number) => (host.resources.has(id) ? { id, name: `Machine ${id}` } : null),
          getNames: async (ids: number[]) => new Map(ids.map((id) => [id, `Machine ${id}`])),
          listIntroducerUserIds: async () => host.introducers,
        },
      },
      resourceAccess: {
        hasPermission: async (subject: PluginAccessPrincipal) => host.managers.has(idOf(subject)),
        canMaintain: async (subject: PluginAccessPrincipal, id: number) =>
          host.maintainers.get(idOf(subject))?.has(id) ?? false,
        canSee: async (_subject: PluginAccessPrincipal, id: number) => host.resources.has(id) && !host.hidden.has(id),
        filterVisible: async (_subject: PluginAccessPrincipal, ids: number[]) =>
          ids.filter((id) => host.resources.has(id) && !host.hidden.has(id)),
        canSeeUsageAttribution: async (subject: PluginAccessPrincipal) => !host.noAttribution.has(idOf(subject)),
        canStart: async (subject: PluginAccessPrincipal, id: number) => ({
          allowed: host.starters.get(id)?.has(idOf(subject)) ?? false,
          requiresSupervision: host.supervised.has(id),
        }),
        getActiveSessions: async (id: number) => host.sessions.filter((session) => session.resourceId === id),
      },
    } as unknown as PluginContext;
  }
}
