// The kept connection to one PrusaLink: it has no push channel, so the status is polled.
import {
  isActive,
  MAX_CAMERA_BYTES,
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
import { cameraImage } from '../shared/camera';
import { readLimited } from '../shared/http';
import { SnapshotPublisher } from '../shared/snapshot';
import type { ApiFile, ApiInfo, ApiJob, ApiStatus } from './api-types';
import { discard, PrusaClient } from './client';
import { deleteFile, fileMetadata, fileUrl, listFiles, uploadFile } from './files';
import { jobId, printerJob, toSnapshot } from './status';

const BASE_CAPABILITIES: readonly Capability[] = ['pause', 'cancel', 'start', 'upload', 'files'];

export class PrusaConnection implements PrinterConnection {
  private readonly client: PrusaClient;
  private readonly publisher: SnapshotPublisher;
  private readonly backoff: Backoff;
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private pollAgain = false;
  private closed = false;

  private info: ApiInfo | null = null;
  private camera: boolean | null = null;
  private job: { id: number; job: PrinterJob | null; metadata: FileMetadata | null } | null = null;
  /** The job a cancel was accepted for. */
  private cancelled: string | null = null;

  constructor(
    config: DriverConfig,
    private readonly context: DriverContext,
    sink: (snapshot: PrinterSnapshot) => void,
  ) {
    this.client = new PrusaClient(config, context.timing.requestTimeoutMs);
    this.publisher = new SnapshotPublisher(offlineSnapshot(new Set(BASE_CAPABILITIES)), sink);
    this.backoff = new Backoff(context.timing.retryMinMs, context.timing.retryMaxMs);
    this.schedule(0);
  }

  snapshot(): PrinterSnapshot {
    return this.publisher.value;
  }

  async execute(command: PrinterCommand): Promise<CommandResult> {
    if (this.closed) return { outcome: 'refused', reason: 'closed' };
    const { type } = command;
    if (type !== 'start' && type !== 'pause' && type !== 'resume' && type !== 'cancel')
      return { outcome: 'refused', reason: 'not_supported' };
    if (!this.snapshot().online) return { outcome: 'unreachable' };
    let sent = false;
    try {
      let method = 'POST';
      let path: string;
      let id: number | null = null;
      if (command.type === 'start') {
        path = fileUrl(command.path);
      } else {
        const status = await this.client.get<ApiStatus>('/api/v1/status');
        id = status ? jobId(status) : null;
        if (id === null) return { outcome: 'refused', reason: 'no_job' };
        method = command.type === 'cancel' ? 'DELETE' : 'PUT';
        path = `/api/v1/job/${id}${command.type === 'cancel' ? '' : `/${command.type}`}`;
      }
      sent = true;
      const response = await this.client.request(method, path);
      await discard(response);
      if (!response.ok)
        return { outcome: 'rejected', reason: response.status === 401 ? 'auth_failed' : `status_${response.status}` };
      if (command.type === 'cancel') this.cancelled = String(id);
      this.schedule(0);
      // The API answers 2xx only once the printer has taken the command.
      return { outcome: 'confirmed' };
    } catch (error) {
      const code = error instanceof PrinterError ? error.code : 'unreachable';
      // Once the command left, a lost answer does not tell whether the printer acted.
      if (code === 'rejected' || code === 'invalid' || code === 'auth_failed')
        return { outcome: 'rejected', reason: code };
      return { outcome: sent ? 'unconfirmed' : 'unreachable', reason: code };
    }
  }

  listFiles(): Promise<PrinterFile[]> {
    return listFiles(this.client);
  }

  deleteFile(path: string): Promise<void> {
    return deleteFile(this.client, path);
  }

  uploadFile(localPath: string, fileName: string): Promise<string> {
    return uploadFile(this.client, localPath, fileName, this.context.timing.requestTimeoutMs);
  }

  async jobMetadata(job: PrinterJob): Promise<FileMetadata | null> {
    const current = this.job?.job && this.job.job.id === job.id ? this.job.metadata : null;
    if (current || !job.filePath) return current;
    try {
      const file = await this.client.get<ApiFile>(fileUrl(job.filePath));
      return fileMetadata(file?.meta);
    } catch {
      return null;
    }
  }

  async cameraSnapshot(): Promise<CameraImage | null> {
    try {
      const response = await this.client.request('GET', '/api/v1/cameras/snap', { headers: { Accept: 'image/*' } });
      if (response.status !== 200) {
        await discard(response);
        return null;
      }
      return cameraImage(await readLimited(response, MAX_CAMERA_BYTES));
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(delayMs: number): void {
    if (this.closed) return;
    if (this.polling && delayMs === 0) {
      this.pollAgain = true;
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.poll(), delayMs);
  }

  private async poll(): Promise<void> {
    if (this.polling || this.closed) return;
    this.polling = true;
    let delay: number;
    try {
      await this.read();
      this.backoff.reset();
      const { pollActiveMs, pollIdleMs } = this.context.timing;
      delay = isActive(this.snapshot().state) ? pollActiveMs : pollIdleMs;
    } catch (error) {
      const code = error instanceof PrinterError ? error.code : 'unreachable';
      this.context.logger.debug(`PrusaLink poll failed: ${code}`);
      if (!this.closed) this.publisher.offline();
      // It may be another printer or newer software that answers next.
      this.info = null;
      this.camera = null;
      this.job = null;
      delay = this.backoff.delay();
    }
    this.polling = false;
    if (this.pollAgain) {
      this.pollAgain = false;
      delay = 0;
    }
    this.schedule(delay);
  }

  private async read(): Promise<void> {
    const status = await this.client.get<ApiStatus>('/api/v1/status');
    if (!status || typeof status.printer?.state !== 'string') throw new PrinterError('rejected', 'no status');
    this.info ??= await this.client.get<ApiInfo>('/api/v1/info');
    this.camera ??= Boolean(status.camera?.id) || (await this.probeCamera());
    const job = await this.readJob(jobId(status));
    if (this.closed) return;
    const previous = this.snapshot();
    const cancelRequested = this.cancelled !== null && this.cancelled === previous.job?.id;
    this.publisher.publish(
      toSnapshot(previous, {
        status,
        job,
        info: this.info,
        capabilities: new Set(this.camera ? [...BASE_CAPABILITIES, 'camera' as const] : BASE_CAPABILITIES),
        cancelRequested,
      }),
    );
  }

  /** `/api/v1/job` once per job; asked again while it does not name the job yet. */
  private async readJob(id: number | null): Promise<PrinterJob | null> {
    if (id === null) return null;
    if (this.job?.id === id && this.job.job) return this.job.job;
    const answer = await this.client.get<ApiJob>('/api/v1/job');
    if (!answer || Number(answer.id) !== id) return null;
    this.job = { id, job: printerJob(answer), metadata: fileMetadata(answer.file?.meta) };
    return this.job.job;
  }

  /** A camera path that hangs or fails says nothing about the printer: then there is no camera. */
  private async probeCamera(): Promise<boolean> {
    try {
      const response = await this.client.request('GET', '/api/v1/cameras/snap', { headers: { Accept: 'image/*' } });
      await discard(response);
      return response.status === 200;
    } catch {
      return false;
    }
  }
}
