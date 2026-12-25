// The kept connection to one printer: reconnects, merges reports, sends commands and offers files and camera.
import {
  type CameraImage,
  type Capability,
  type CommandResult,
  type DriverContext,
  type FileMetadata,
  offlineSnapshot,
  type PrinterCommand,
  type PrinterConnection,
  PrinterError,
  type PrinterFile,
  type PrinterJob,
  type PrinterSnapshot,
  type PrinterState,
} from '../contract';
import { Backoff } from '../shared/backoff';
import { SnapshotPublisher } from '../shared/snapshot';
import { asNumber, asObject, asText, baseName } from '../shared/values';
import { fetchCameraFrame } from './camera';
import {
  controlRequest,
  getVersion,
  pushAll,
  readAnswer,
  type Request,
  type StartedJob,
  startRequest,
  type Answer,
} from './commands';
import type { BambuConfig } from './config';
import { CERTIFICATE_CHANGED, faults } from './faults';
import { PrinterStorage, printable, withoutExtension } from './files';
import { readJobMetadata } from './metadata';
import { type BambuModel, modelOfSerial } from './models';
import { type MqttSession, openMqttSession } from './mqtt-session';
import {
  chamberLight,
  materials,
  mergeReport,
  printState,
  progress,
  signatureRequired,
  startsJob,
  temperatures,
  type Report,
  withoutLastJob,
} from './report';
import { CertificateChangedError, type CertificatePin } from './tls';

interface Waiting {
  request: Request;
  sequenceId: string;
  done(answer: Answer | null): void;
}

export class BambuConnection implements PrinterConnection {
  private readonly model: BambuModel;
  private readonly capabilities: Capability[];
  private readonly publisher: SnapshotPublisher;
  private readonly backoff: Backoff;
  private readonly storage: PrinterStorage;
  private session: MqttSession | null = null;
  private report: Report = {};
  private state: PrinterState | null = null;
  private started: StartedJob | null = null;
  /** The certificate seen first, when none was pinned: files and camera must show the same. */
  private seenCertificate: string | null = null;
  private refusedUnsigned = false;
  private lastReportAt = 0;
  private sequence = 0;
  private generation = 0;
  private closed = false;
  private retry: NodeJS.Timeout | null = null;
  private watch: NodeJS.Timeout | null = null;
  private readonly waiting = new Set<Waiting>();
  private metadata: { key: string; value: Promise<FileMetadata | null> } | null = null;

  constructor(
    private readonly config: BambuConfig,
    private readonly context: DriverContext,
    sink: (snapshot: PrinterSnapshot) => void,
  ) {
    const { timing } = context;
    this.model = modelOfSerial(config.serial);
    this.capabilities = ['pause', 'cancel', 'start', 'upload', 'files', 'light'];
    if (this.model.camera) this.capabilities.push('camera');
    this.publisher = new SnapshotPublisher(offlineSnapshot(new Set(this.capabilities)), sink);
    this.backoff = new Backoff(timing.retryMinMs, timing.retryMaxMs);
    this.storage = new PrinterStorage(config, () => this.pin(), timing.requestTimeoutMs);
    void this.connect();
  }

  snapshot(): PrinterSnapshot {
    return this.publisher.value;
  }

  private pin(): CertificatePin {
    return { expected: this.config.pinnedCertificate ?? this.seenCertificate };
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    const current = () => !this.closed && generation === this.generation;
    this.report = {};
    try {
      // A certificate seen earlier only binds this connection: a printer may get a new one.
      const session = await openMqttSession(
        this.config,
        { expected: this.config.pinnedCertificate },
        this.context.timing.requestTimeoutMs,
        { report: (payload) => current() && this.receive(payload), closed: () => current() && this.lost() },
      );
      if (!current()) return session.close();
      this.session = session;
      this.seenCertificate = session.fingerprint;
      this.lastReportAt = Date.now();
      this.watchSilence();
      await session.publish(pushAll());
    } catch (error) {
      if (!current()) return;
      this.context.logger.debug(`bambu: connection failed (${error instanceof Error ? error.message : 'unknown'})`);
      if (error instanceof CertificateChangedError) {
        this.publisher.publish({ ...this.snapshot(), online: false, faults: [CERTIFICATE_CHANGED] });
      }
      this.lost();
    }
  }

  private lost(): void {
    if (this.closed) return;
    this.generation += 1;
    this.disconnect();
    this.publisher.offline();
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.connect(), this.backoff.delay());
  }

  private disconnect(): void {
    if (this.watch) clearInterval(this.watch);
    this.watch = null;
    this.session?.close();
    this.session = null;
    for (const item of [...this.waiting]) item.done(null);
  }

  /** Asks a quiet printer for a sign of life, and gives up after `silenceMs`. */
  private watchSilence(): void {
    const { silenceMs } = this.context.timing;
    this.watch = setInterval(
      () => {
        const quiet = Date.now() - this.lastReportAt;
        if (quiet >= silenceMs) this.lost();
        else if (quiet >= silenceMs / 3) this.session?.publish(getVersion()).catch(() => undefined);
      },
      Math.max(10, Math.floor(silenceMs / 6)),
    );
  }

  private receive(payload: Report): void {
    this.lastReportAt = Date.now();
    for (const item of [...this.waiting]) {
      const answer = readAnswer(payload, item.request, item.sequenceId);
      if (answer) item.done(answer);
    }
    const print = asObject(payload['print']);
    if (print && print['command'] === 'push_status') {
      if (startsJob(this.state, print)) this.report = withoutLastJob(this.report);
      this.report = mergeReport(this.report, print);
    }
    if (!this.report['gcode_state']) return;
    this.backoff.reset();
    this.update();
  }

  private update(): void {
    const print = this.report;
    const before = this.state;
    this.state = printState(print, before);
    const signature = signatureRequired(print);
    if (signature === false) this.refusedUnsigned = false;
    const slots = materials(print);
    const capabilities = new Set(this.capabilities);
    if (slots.length > 1) capabilities.add('materials');
    const remaining = asNumber(print['mc_remaining_time']);
    const active = this.state === 'printing' || this.state === 'paused' || this.state === 'preparing';
    const startedAt = asNumber(print['gcode_start_time']);
    this.publisher.publish({
      online: true,
      state: this.state,
      // While heating and levelling, `mc_percent` is not yet about the print.
      progress: this.state === 'preparing' ? 0 : progress(print),
      // Firmware keeps the last estimate after a job ended.
      remainingSeconds: !active || remaining === null ? null : remaining * 60,
      elapsedSeconds: active && startedAt ? Math.max(0, Math.round(Date.now() / 1000 - startedAt)) : null,
      layer: asNumber(print['layer_num']),
      totalLayers: asNumber(print['total_layer_num']) || null,
      job: this.job(print),
      temperatures: temperatures(print, this.model),
      light: chamberLight(print),
      materials: slots,
      measuredGrams: null,
      // Its percentage is one of time: the start routine is more than half of a small print.
      progressIncludesStart: true,
      faults: faults(print, this.state),
      controllable: signature !== true && !this.refusedUnsigned,
      capabilities,
      diagnostics: {
        'bambu.model': this.model.name || null,
        'bambu.wifiSignal': asText(print['wifi_signal'], 20),
        'bambu.stage': asNumber(print['stg_cur']),
        'bambu.nozzleDiameter': asText(print['nozzle_diameter'], 10),
        'bambu.sdCard': typeof print['sdcard'] === 'boolean' ? print['sdcard'] : null,
        'bambu.signedCommandsRequired': signature,
      },
    });
  }

  private job(print: Report): PrinterJob | null {
    const subtask = asText(print['subtask_name']);
    const file = baseName(asText(print['gcode_file']) ?? '');
    // `plate_1.gcode` is the file inside a 3MF, not the job's name.
    const named = file && printable(file) && !/^plate_\d+\.gcode$/i.test(file) ? file : null;
    const name = subtask ?? named;
    if (!name) return null;
    const ids = [print['task_id'], print['subtask_id']].map((id) => asText(id, 40));
    const id = ids.find((item) => item && item !== '0') ?? null;
    const started = this.started;
    if (started && (name === started.subtaskName || withoutExtension(name) === withoutExtension(started.fileName))) {
      return { id, fileName: started.fileName, filePath: started.filePath };
    }
    const full = named && withoutExtension(named) === withoutExtension(name) ? named : name;
    return { id, fileName: full, filePath: null };
  }

  async execute(command: PrinterCommand): Promise<CommandResult> {
    const snapshot = this.snapshot();
    if (!this.session || !snapshot.online) return { outcome: 'unreachable' };
    if (!snapshot.controllable) return { outcome: 'refused', reason: 'developer_mode_required' };
    try {
      let request: Request;
      if (command.type === 'start') {
        if (snapshot.state === 'printing' || snapshot.state === 'paused' || snapshot.state === 'preparing') {
          return { outcome: 'refused', reason: 'busy' };
        }
        const hasAms = snapshot.materials.some((slot) => slot.slot !== 254);
        const start = startRequest(command, this.model, hasAms);
        this.started = start.job;
        request = start.request;
      } else request = controlRequest(command);
      return await this.send(request);
    } catch (error) {
      return { outcome: 'refused', reason: error instanceof PrinterError ? error.message : 'failed' };
    }
  }

  /** Publishes once and waits for the printer's answer. */
  private async send(request: Request): Promise<CommandResult> {
    const sequenceId = String(++this.sequence);
    let timer: NodeJS.Timeout | undefined;
    let item: Waiting | undefined;
    const answered = new Promise<Answer | null>((resolve) => {
      item = {
        request,
        sequenceId,
        done: (answer) => {
          clearTimeout(timer);
          this.waiting.delete(item as Waiting);
          resolve(answer);
        },
      };
      this.waiting.add(item);
      timer = setTimeout(() => item?.done(null), this.context.timing.requestTimeoutMs);
    });
    try {
      await this.session?.publish({ [request.group]: { sequence_id: sequenceId, ...request.body } });
    } catch {
      item?.done(null);
      return { outcome: 'unreachable' };
    }
    const answer = await answered;
    if (!answer) return { outcome: 'unconfirmed' };
    if (answer.accepted) return { outcome: 'confirmed' };
    if (answer.unsigned) {
      this.refusedUnsigned = true;
      if (this.session) this.update();
      return { outcome: 'rejected', reason: 'developer_mode_required' };
    }
    return { outcome: 'rejected', reason: answer.reason };
  }

  listFiles(): Promise<PrinterFile[]> {
    return this.storage.list();
  }

  deleteFile(path: string): Promise<void> {
    return this.storage.remove(path);
  }

  uploadFile(localPath: string, fileName: string): Promise<string> {
    return this.storage.upload(localPath, fileName);
  }

  jobMetadata(job: PrinterJob): Promise<FileMetadata | null> {
    const key = JSON.stringify([job.id, job.fileName, job.filePath]);
    if (this.metadata?.key !== key) {
      const value = readJobMetadata(this.storage, job).catch(() => {
        // Ask again next time.
        if (this.metadata?.key === key) this.metadata = null;
        return null;
      });
      this.metadata = { key, value };
    }
    return this.metadata.value;
  }

  async cameraSnapshot(): Promise<CameraImage | null> {
    if (!this.model.camera || this.closed) return null;
    try {
      return await fetchCameraFrame(this.config, this.pin(), this.context.timing.requestTimeoutMs);
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    this.disconnect();
    this.storage.close();
  }
}
