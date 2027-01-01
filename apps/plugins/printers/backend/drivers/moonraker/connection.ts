// One kept connection to Moonraker: a websocket for the status, HTTP for commands and files.
import { openAsBlob } from 'node:fs';
import {
  offlineSnapshot,
  PrinterError,
  type CameraImage,
  type Capability,
  type CommandResult,
  type DriverConfig,
  type DriverContext,
  type FileMetadata,
  type PrinterCommand,
  type PrinterConnection,
  type PrinterFile,
  type PrinterJob,
  type PrinterSnapshot,
} from '../contract';
import { Backoff } from '../shared/backoff';
import { baseUrl, commandFailure, encodePath } from '../shared/http';
import { SnapshotPublisher } from '../shared/snapshot';
import { asNumber, asObject, asText, baseName } from '../shared/values';
import { fetchSnapshot, firstSnapshotUrls } from '../shared/webcam';
import type {
  FileEntry,
  GcodeMetadata,
  Klippy,
  LightSource,
  ObjectStatus,
  PowerDevice,
  PrinterInfo,
  ServerInfo,
  WebcamEntry,
} from './api-types';
import { MoonrakerClient, printerPort } from './client';
import { lightSource, wantedObjects } from './discovery-objects';
import { KlipperHandling } from './handling';
import { RpcSocket } from './rpc';
import { buildSnapshot, printerAway } from './status';

export const FILE_EXTENSIONS = ['.gcode'] as const;
const BASE_CAPABILITIES: Capability[] = ['pause', 'cancel', 'start', 'upload', 'files'];
/** An upload also gets the time it takes at this speed, on top of the request time limit. */
const UPLOAD_BYTES_PER_MS = 200;

/** The states each job command is for: Klipper would run the macro (and may move) even with nothing to print. */
const APPLIES_TO: Record<'pause' | 'resume' | 'cancel', readonly string[]> = {
  pause: ['preparing', 'printing'],
  resume: ['paused'],
  cancel: ['preparing', 'printing', 'paused'],
};

/** Metadata that could not be read is asked for again after this long. */
const METADATA_RETRY_MS = 30_000;

export class MoonrakerConnection implements PrinterConnection {
  private readonly client: MoonrakerClient;
  private readonly publisher: SnapshotPublisher;
  private readonly backoff: Backoff;
  private socket: RpcSocket | null = null;
  private wake: (() => void) | null = null;
  private closed = false;

  private klippy: Klippy = { state: 'disconnected', message: null };
  private objects: ObjectStatus = {};
  private subscribed = false;
  private subscribing = false;
  private loaded: string[] = [];
  private powerDevices: PowerDevice[] = [];
  private light: LightSource | null = null;
  private cameraUrls: URL[] = [];
  private metadata: { fileName: string; value: GcodeMetadata | null; retryAt: number | null } | null = null;
  private lastHeard = 0;
  private readonly handling: KlipperHandling;

  constructor(
    private readonly config: DriverConfig,
    private readonly context: DriverContext,
    sink: (snapshot: PrinterSnapshot) => void,
  ) {
    this.client = new MoonrakerClient(config, context.timing.requestTimeoutMs);
    this.handling = new KlipperHandling(
      this.client,
      {
        objects: () => this.objects,
        loaded: () => this.loaded,
        changed: () => this.publisher.value.online && this.publish(),
      },
      context.timing.requestTimeoutMs,
    );
    this.publisher = new SnapshotPublisher(offlineSnapshot(new Set(BASE_CAPABILITIES)), (snapshot) => {
      if (!this.closed) sink(snapshot);
    });
    this.backoff = new Backoff(context.timing.retryMinMs, context.timing.retryMaxMs);
    void this.run();
  }

  snapshot(): PrinterSnapshot {
    return this.publisher.value;
  }

  private async run(): Promise<void> {
    while (!this.closed) {
      try {
        await this.session();
      } catch (error) {
        const code = error instanceof PrinterError ? error.code : 'unreachable';
        this.context.logger.debug(`Moonraker connection failed: ${code}`);
      }
      this.socket?.terminate();
      this.socket = null;
      this.subscribed = false;
      this.subscribing = false;
      if (this.closed) return;
      this.publisher.offline();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, this.backoff.delay());
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }

  /** Opens the websocket and resolves when it closes again. */
  private async session(): Promise<void> {
    const { requestTimeoutMs, silenceMs } = this.context.timing;
    let url = `${baseUrl(this.config.host, printerPort(this.config), 'ws')}/websocket`;
    if (this.config.secrets.apiKey) {
      const token = await this.client.get<unknown>('/access/oneshot_token');
      if (typeof token !== 'string') throw new PrinterError('rejected');
      url += `?token=${encodeURIComponent(token)}`;
    }
    if (this.closed) return;
    const socket = new RpcSocket(url, requestTimeoutMs, {
      notify: (method, params) => this.notified(method, params),
      heard: () => {
        this.lastHeard = Date.now();
      },
    });
    this.socket = socket;
    await socket.opened;
    this.lastHeard = Date.now();
    this.objects = {};
    await this.refresh();
    this.backoff.reset();
    const watch = setInterval(
      () => {
        const quiet = Date.now() - this.lastHeard;
        if (quiet > silenceMs) socket.terminate();
        // Klipper says nothing while idle: ask, and notice a Klipper that became ready or a subscription that failed.
        else if (quiet > silenceMs / 3 || this.klippy.state !== 'ready' || !this.subscribed)
          this.refresh().catch(() => undefined);
      },
      Math.max(20, silenceMs / 3),
    );
    try {
      await socket.closed;
    } finally {
      clearInterval(watch);
    }
  }

  private async refresh(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    const info = asObject(await socket.call('server.info')) as ServerInfo | null;
    const state = asText(info?.klippy_state, 40) ?? 'disconnected';
    let message: string | null = null;
    if (state !== 'ready') {
      const printer = asObject(await socket.call('printer.info').catch(() => null)) as PrinterInfo | null;
      message = asText(printer?.state_message, 500);
      this.subscribed = false;
    }
    this.klippy = { state, message };
    if (state === 'ready' && !this.subscribed) await this.subscribe(socket);
    this.publish();
  }

  private async subscribe(socket: RpcSocket): Promise<void> {
    if (this.subscribing) return;
    this.subscribing = true;
    try {
      const list = asObject(await socket.call('printer.objects.list'))?.objects;
      this.loaded = Array.isArray(list) ? list.filter((name): name is string => typeof name === 'string') : [];
      await this.loadExtras();
      const answer = asObject(await socket.call('printer.objects.subscribe', { objects: wantedObjects(this.loaded) }));
      this.objects = {};
      this.merge(answer?.status);
      this.subscribed = true;
    } finally {
      this.subscribing = false;
    }
  }

  /** Limits, power devices and webcams are optional components; a printer without them is fine. */
  private async loadExtras(): Promise<void> {
    await this.handling.loadLimits();
    const power = await this.client.get<{ devices?: PowerDevice[] }>('/machine/device_power/devices').catch(() => null);
    this.powerDevices = Array.isArray(power?.devices) ? power.devices.filter(asObject) : [];
    this.light = lightSource(this.powerDevices, this.loaded);
    const webcams = await this.client.get<{ webcams?: WebcamEntry[] }>('/server/webcams/list').catch(() => null);
    this.cameraUrls = firstSnapshotUrls(
      Array.isArray(webcams?.webcams) ? webcams.webcams.filter(asObject) : [],
      this.config.host,
      printerPort(this.config),
    );
  }

  private merge(status: unknown): void {
    for (const [name, value] of Object.entries(asObject(status) ?? {})) {
      const fields = asObject(value);
      // Only what was asked for: anything else would pile up.
      if (this.subscribed && !Object.hasOwn(this.objects, name)) continue;
      if (fields && name !== '__proto__') this.objects[name] = { ...this.objects[name], ...fields };
    }
  }

  private notified(method: string, params: unknown[]): void {
    switch (method) {
      case 'notify_status_update':
        if (!this.subscribed) return;
        this.merge(params[0]);
        break;
      case 'notify_klippy_ready':
        this.klippy = { state: 'ready', message: null };
        this.subscribed = false;
        this.refresh().catch(() => undefined);
        return;
      case 'notify_klippy_disconnected':
        this.klippy = { state: 'disconnected', message: null };
        break;
      case 'notify_klippy_shutdown':
        // Its message tells a printer without power from one that stopped with an error.
        this.refresh().catch(() => {
          this.klippy = { state: 'shutdown', message: null };
          this.publish();
        });
        return;
      case 'notify_power_changed': {
        const device = asObject(params[0]) as PowerDevice | null;
        if (!device) return;
        this.powerDevices = [...this.powerDevices.filter((item) => item.device !== device.device), device];
        break;
      }
      default:
        return;
    }
    this.publish();
  }

  private capabilities(): ReadonlySet<Capability> {
    const capabilities = new Set<Capability>([...BASE_CAPABILITIES, ...this.handling.capabilities()]);
    if (this.light) capabilities.add('light');
    if (this.cameraUrls.length) capabilities.add('camera');
    return capabilities;
  }

  private publish(): void {
    if (this.closed || (this.klippy.state === 'ready' && !this.subscribed)) return;
    if (printerAway(this.klippy)) return this.publisher.away(this.capabilities());
    const fileName = asText(this.objects.print_stats?.filename, 400);
    const retryAt = this.metadata?.retryAt ?? null;
    if (fileName && (this.metadata?.fileName !== fileName || (retryAt !== null && Date.now() >= retryAt)))
      this.loadMetadata(fileName);
    // Only as a print begins: what fails after that is news.
    if (this.objects.print_stats?.state === 'printing' && this.publisher.value.state !== 'printing')
      this.handling.forgetFailure();
    this.publisher.publish(
      buildSnapshot({
        klippy: this.klippy,
        objects: this.objects,
        metadata: this.metadata && this.metadata.fileName === fileName ? this.metadata.value : null,
        previous: this.publisher.value,
        capabilities: this.capabilities(),
        light: this.light,
        powerDevices: this.powerDevices,
        handling: {
          materials: this.handling.materials(),
          filament: this.handling.state(),
          homed: this.handling.homed(),
          maxTemperatures: this.handling.maxTemperatures(),
        },
      }),
    );
  }

  private loadMetadata(fileName: string): void {
    const entry: NonNullable<typeof this.metadata> = { fileName, value: null, retryAt: null };
    this.metadata = entry;
    this.fetchMetadata(fileName)
      .then((value) => {
        entry.value = value;
        if (this.metadata === entry && value && this.publisher.value.online) this.publish();
      })
      .catch(() => {
        entry.retryAt = Date.now() + METADATA_RETRY_MS;
      });
  }

  private async fetchMetadata(fileName: string): Promise<GcodeMetadata | null> {
    const answer = await this.client.get<unknown>(`/server/files/metadata?filename=${encodeURIComponent(fileName)}`);
    return asObject(answer) as GcodeMetadata | null;
  }

  async execute(command: PrinterCommand): Promise<CommandResult> {
    if (this.closed || !this.publisher.value.online) return { outcome: 'unreachable', reason: 'unreachable' };
    let path: string;
    switch (command.type) {
      case 'pause':
      case 'resume':
      case 'cancel':
        if (!APPLIES_TO[command.type].includes(this.publisher.value.state ?? ''))
          return { outcome: 'refused', reason: 'no_job' };
        path = `/printer/print/${command.type}`;
        break;
      case 'start':
        try {
          encodePath(command.path);
        } catch {
          return { outcome: 'refused', reason: 'invalid' };
        }
        if (command.materialMapping?.some((slot) => slot >= 0)) {
          try {
            await this.handling.map(command.materialMapping);
          } catch {
            // With the wrong slots it would print in the wrong material.
            return { outcome: 'refused', reason: 'mapping_failed' };
          }
        }
        path = `/printer/print/start?filename=${encodeURIComponent(command.path)}`;
        break;
      case 'light': {
        const light = this.light;
        if (!light) return { outcome: 'refused', reason: 'not_supported' };
        path =
          light.kind === 'power'
            ? `/machine/device_power/device?device=${encodeURIComponent(light.name)}&action=${command.on ? 'on' : 'off'}`
            : `/printer/gcode/script?script=${encodeURIComponent(`SET_PIN PIN=${light.name} VALUE=${command.on ? 1 : 0}`)}`;
        break;
      }
      default:
        return this.handling.execute(command);
    }
    try {
      await this.client.post(path);
      return { outcome: 'confirmed' };
    } catch (error) {
      return commandFailure(error);
    }
  }

  async listFiles(): Promise<PrinterFile[]> {
    const entries = await this.client.get<FileEntry[]>('/server/files/list?root=gcodes');
    if (!Array.isArray(entries)) throw new PrinterError('rejected', 'unexpected answer');
    const files: PrinterFile[] = [];
    for (const entry of entries) {
      const path = asText(asObject(entry)?.path, 1000);
      if (!path || !FILE_EXTENSIONS.some((extension) => path.toLowerCase().endsWith(extension))) continue;
      const modified = asNumber(entry.modified);
      files.push({
        path,
        name: baseName(path),
        sizeBytes: asNumber(entry.size),
        modifiedAt: modified === null || Math.abs(modified) > 1e11 ? null : new Date(modified * 1000).toISOString(),
      });
    }
    return files;
  }

  async deleteFile(path: string): Promise<void> {
    await this.client.delete(`/server/files/gcodes/${encodePath(path)}`);
  }

  async uploadFile(localPath: string, fileName: string): Promise<string> {
    let file: Blob;
    try {
      file = await openAsBlob(localPath);
    } catch {
      throw new PrinterError('invalid', 'the file cannot be read');
    }
    const form = new FormData();
    form.append('root', 'gcodes');
    form.append('file', file, fileName);
    const timeout = this.context.timing.requestTimeoutMs + Math.ceil(file.size / UPLOAD_BYTES_PER_MS);
    const answer = asObject(await this.client.upload(form, timeout));
    // The same name may get new contents: forget what was known about it.
    this.metadata = null;
    return asText(asObject(answer?.item)?.path, 1000) ?? fileName;
  }

  async jobMetadata(job: PrinterJob): Promise<FileMetadata | null> {
    const value = await this.fetchMetadata(job.filePath ?? job.fileName).catch(() => null);
    if (!value) return null;
    const metadata: FileMetadata = {
      grams: asNumber(value.filament_weight_total) || null,
      durationSeconds: asNumber(value.estimated_time) || null,
      materialType: asText(asText(value.filament_type, 100)?.split(';')[0].trim(), 40),
      printerModel: null,
    };
    return Object.values(metadata).some((item) => item !== null) ? metadata : null;
  }

  async cameraSnapshot(): Promise<CameraImage | null> {
    return fetchSnapshot(this.cameraUrls, this.context.timing.requestTimeoutMs);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.socket?.terminate();
    this.wake?.();
  }
}
