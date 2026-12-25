// One kept connection to OctoPrint: push updates over the websocket, polling whenever those are quiet.
import type WebSocket from 'ws';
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
import { fetchSnapshot, snapshotUrls } from '../moonraker/webcam';
import { Backoff } from '../shared/backoff';
import { baseUrl, readJson } from '../shared/http';
import { SnapshotPublisher } from '../shared/snapshot';
import { asObject, asText } from '../shared/values';
import type { CurrentUser, JobInfo, ProgressInfo, Settings, StateInfo, Temperatures } from './api-types';
import { encodePath, OctoPrintClient } from './client';
import { jobMetadata, listFiles, uploadFile } from './files';
import { openPush } from './socket';
import { buildSnapshot, EMPTY_STATUS, OutcomeTracker, type OctoStatus } from './status';

/** What a key may do, from its user's permissions. */
export function controls(user: CurrentUser | null): boolean {
  const permissions: unknown[] = Array.isArray(user?.permissions) ? user.permissions : [];
  return permissions.includes('PRINT') || permissions.includes('ADMIN');
}

interface Profile {
  controllable: boolean;
  cameraUrls: URL[];
  version: string | null;
}

export class OctoPrintConnection implements PrinterConnection {
  private readonly client: OctoPrintClient;
  private readonly publisher: SnapshotPublisher;
  private readonly backoff: Backoff;
  private readonly pushBackoff: Backoff;
  private readonly tracker = new OutcomeTracker();
  private status: OctoStatus = EMPTY_STATUS;
  /** What is read once each time the printer comes online. */
  private profile: Profile | null = null;
  private push: WebSocket | null = null;
  private pushOpening = false;
  private pushAt = 0;
  private lastPush = 0;
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(
    private readonly config: DriverConfig,
    private readonly context: DriverContext,
    sink: (snapshot: PrinterSnapshot) => void,
  ) {
    const { retryMinMs, retryMaxMs, requestTimeoutMs } = context.timing;
    this.client = new OctoPrintClient(config, requestTimeoutMs);
    this.publisher = new SnapshotPublisher(offlineSnapshot(), (snapshot) => {
      if (!this.closed) sink(snapshot);
    });
    this.backoff = new Backoff(retryMinMs, retryMaxMs);
    this.pushBackoff = new Backoff(retryMinMs, retryMaxMs);
    this.schedule(0);
  }

  snapshot(): PrinterSnapshot {
    return this.publisher.value;
  }

  private interval(): number {
    const { pollActiveMs, pollIdleMs, silenceMs } = this.context.timing;
    const active = ['preparing', 'printing', 'paused'].includes(this.publisher.value.state ?? '');
    return Math.min(active ? pollActiveMs : pollIdleMs, silenceMs);
  }

  private schedule(delay: number): void {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), delay);
  }

  private async tick(): Promise<void> {
    try {
      // While updates are pushed there is nothing to ask for.
      if (!this.profile || Date.now() - this.lastPush >= this.interval()) await this.poll();
      this.backoff.reset();
      this.openPush();
      this.schedule(this.interval());
    } catch (error) {
      const code = error instanceof PrinterError ? error.code : 'unreachable';
      this.context.logger.debug(`OctoPrint connection failed: ${code}`);
      this.profile = null;
      this.push?.terminate();
      this.publisher.offline();
      this.schedule(this.backoff.delay());
    }
  }

  private async loadProfile(): Promise<Profile> {
    const version = await this.client.get<{ server?: unknown }>('/api/version');
    const user = await this.client.get<CurrentUser>('/api/currentuser');
    const settings = await this.client.get<Settings>('/api/settings').catch(() => null);
    const webcam = settings?.webcam;
    const url = webcam?.snapshotUrl || webcam?.webcams?.find((cam) => cam?.compat?.snapshot)?.compat?.snapshot;
    return {
      controllable: controls(user),
      cameraUrls: webcam?.webcamEnabled === false ? [] : snapshotUrls(url, this.config.host, this.config.port ?? 80),
      version: asText(version?.server, 40),
    };
  }

  private async poll(): Promise<void> {
    this.profile ??= await this.loadProfile();
    const job = await this.client.get<{ job?: JobInfo; progress?: ProgressInfo; state?: unknown; error?: unknown }>(
      '/api/job',
    );
    const response = await this.client.raw('GET', '/api/printer');
    let printer: { state?: StateInfo; temperature?: Temperatures } | null = null;
    if (response.ok) printer = await readJson<NonNullable<typeof printer>>(response);
    else await response.body?.cancel().catch(() => undefined);
    // 409: OctoPrint runs, but no printer is connected to it.
    if (!printer && response.status !== 409) throw new PrinterError('rejected', `status ${response.status}`);
    this.status = {
      job: job.job ?? null,
      progress: job.progress ?? null,
      state: printer?.state ?? {
        text: asText(job.state) ?? 'Offline',
        error: job.error,
        flags: { closedOrError: true },
      },
      temperatures: printer?.temperature ?? null,
    };
    this.publish();
  }

  private openPush(): void {
    if (this.closed || this.push || this.pushOpening || Date.now() < this.pushAt) return;
    this.pushOpening = true;
    this.startPush()
      .catch(() => {
        this.pushAt = Date.now() + this.pushBackoff.delay();
      })
      .finally(() => {
        this.pushOpening = false;
      });
  }

  private async startPush(): Promise<void> {
    const login = await this.client.post<{ name?: unknown; session?: unknown }>('/api/login', { passive: true });
    const name = asText(login?.name, 200);
    const session = asText(login?.session, 500);
    if (!name || !session || this.closed) throw new PrinterError('rejected');
    const url = `${baseUrl(this.config.host, this.config.port, 'ws')}/sockjs/websocket`;
    const socket = openPush(url, `${name}:${session}`, this.context.timing.requestTimeoutMs, {
      message: (type, payload) => this.pushed(type, payload),
      close: () => {
        if (this.push !== socket) return;
        this.push = null;
        this.lastPush = 0;
        this.pushAt = Date.now() + this.pushBackoff.delay();
        // Find out at once whether the printer is still there.
        if (this.profile) this.schedule(0);
      },
    });
    this.push = socket;
  }

  private pushed(type: string, payload: Record<string, unknown>): void {
    if (this.closed || !this.profile) return;
    if (type === 'event') {
      this.tracker.event(payload.type, payload.payload);
      return;
    }
    if (type === 'reauthRequired') {
      this.push?.terminate();
      return;
    }
    if (type !== 'current' && type !== 'history') return;
    const temps = Array.isArray(payload.temps) ? (asObject(payload.temps.at(-1)) as Temperatures | null) : null;
    if (!asObject(payload.state)) return;
    this.lastPush = Date.now();
    this.pushBackoff.reset();
    this.status = {
      state: payload.state as StateInfo,
      job: asObject(payload.job) as JobInfo | null,
      progress: asObject(payload.progress) as ProgressInfo | null,
      temperatures: temps ?? this.status.temperatures,
    };
    this.publish();
  }

  private capabilities(controllable: boolean, camera: boolean): ReadonlySet<Capability> {
    const list: Capability[] = controllable ? ['pause', 'cancel', 'start', 'upload', 'files'] : ['files'];
    if (camera) list.push('camera');
    return new Set(list);
  }

  private publish(): void {
    const profile = this.profile;
    if (this.closed || !profile) return;
    this.publisher.publish(
      buildSnapshot(this.status, this.tracker.apply(this.status), {
        capabilities: this.capabilities(profile.controllable, profile.cameraUrls.length > 0),
        controllable: profile.controllable,
        version: profile.version,
      }),
    );
  }

  async execute(command: PrinterCommand): Promise<CommandResult> {
    if (command.type === 'light') return { outcome: 'refused', reason: 'the printer has no light' };
    if (this.closed || !this.publisher.value.online)
      return { outcome: 'unreachable', reason: 'the printer is offline' };
    if (!this.publisher.value.controllable) return { outcome: 'refused', reason: 'the API key may not print' };
    try {
      if (command.type === 'start') {
        await this.client.act('POST', `/api/files/local/${encodePath(command.path)}`, {
          command: 'select',
          print: true,
        });
      } else if (command.type === 'cancel') {
        await this.client.act('POST', '/api/job', { command: 'cancel' });
      } else {
        await this.client.act('POST', '/api/job', { command: 'pause', action: command.type });
      }
    } catch (error) {
      const code = error instanceof PrinterError ? error.code : 'unreachable';
      if (code === 'invalid') return { outcome: 'refused', reason: 'the path is not valid' };
      if (code === 'timeout') return { outcome: 'unconfirmed', reason: 'no answer in time' };
      if (code === 'unreachable') return { outcome: 'unreachable', reason: 'the printer did not answer' };
      return { outcome: 'rejected', reason: error instanceof PrinterError ? error.message : code };
    }
    this.lastPush = 0;
    this.schedule(Math.min(200, this.context.timing.pollActiveMs));
    // OctoPrint answers 2xx only once it has taken the command.
    return { outcome: 'confirmed' };
  }

  listFiles(): Promise<PrinterFile[]> {
    return listFiles(this.client);
  }

  async deleteFile(path: string): Promise<void> {
    await this.client.act('DELETE', `/api/files/local/${encodePath(path)}`);
  }

  uploadFile(localPath: string, fileName: string): Promise<string> {
    return uploadFile(this.client, localPath, fileName, this.context.timing.requestTimeoutMs);
  }

  jobMetadata(job: PrinterJob): Promise<FileMetadata | null> {
    return jobMetadata(this.client, job, this.status.job);
  }

  async cameraSnapshot(): Promise<CameraImage | null> {
    return fetchSnapshot(this.profile?.cameraUrls ?? [], this.context.timing.requestTimeoutMs);
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.push?.terminate();
  }
}
