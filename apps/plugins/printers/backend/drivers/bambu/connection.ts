// The kept connection to one printer: reconnects, merges reports, sends commands and offers files and camera.
import {
  type CameraImage,
  type Capability,
  type CommandResult,
  type DriverContext,
  EXTERNAL_SPOOL_SLOT,
  type FileMetadata,
  type FilamentOperation,
  type HandlingCommand,
  isActive,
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
  isControl,
  pushAll,
  readAnswer,
  type Request,
  type StartedJob,
  startRequest,
  type Answer,
} from './commands';
import type { BambuConfig } from './config';
import { CERTIFICATE_CHANGED, faults, refusalOf } from './faults';
import { externalSpoolId, filamentState, hasTwoNozzles, materials } from './filament';
import { PrinterStorage, printable, storedName, withoutExtension } from './files';
import { calibrationReset, handlingRequest } from './handling';
import { readJobMetadata } from './metadata';
import { type BambuModel, modelOfSerial } from './models';
import { type MqttSession, openMqttSession } from './mqtt-session';
import {
  chamberLight,
  homed,
  maxTemperatures,
  mergeReport,
  nozzleDiameter,
  printState,
  progress,
  seriousMessages,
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

/** Take minutes: only an explicit refusal is a failure, the reports tell the rest. */
const LONG_COMMANDS: readonly PrinterCommand['type'][] = ['load', 'unload', 'home'];

/** After it took a command the printer needs a moment before it reports the change of filament. */
const BEGINS_WITHIN_MS = 10_000;

export class BambuConnection implements PrinterConnection {
  private readonly model: BambuModel;
  private readonly capabilities: Capability[];
  private readonly publisher: SnapshotPublisher;
  private readonly backoff: Backoff;
  private readonly storage: PrinterStorage;
  private session: MqttSession | null = null;
  private report: Report = {};
  private state: PrinterState | null = null;
  /** Serious messages that were there when the running job began. */
  private standing: string[] = [];
  /** The last start sent, until the printer reports the job; then it is `started`. */
  private starting: StartedJob | null = null;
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
  /** A change of filament the printer took and does not report yet. */
  private beginning: FilamentOperation | null = null;
  private beginningTimer: NodeJS.Timeout | null = null;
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
    // Another job may have begun without contact.
    this.metadata = null;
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
    this.begins(null);
  }

  private begins(operation: FilamentOperation | null): void {
    if (this.beginningTimer) clearTimeout(this.beginningTimer);
    this.beginningTimer = null;
    this.beginning = operation;
    if (!operation) return;
    this.beginningTimer = setTimeout(() => {
      this.begins(null);
      if (this.session) this.update();
    }, BEGINS_WITHIN_MS);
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
      if (startsJob(this.state, print)) {
        this.report = withoutLastJob(this.report);
        // The next job may have the name of the last one and be another file.
        this.started = this.starting;
        this.starting = null;
        this.metadata = null;
      }
      this.report = mergeReport(this.report, print);
    }
    if (!this.report['gcode_state']) return;
    this.backoff.reset();
    this.update();
  }

  private update(): void {
    const print = this.report;
    const before = this.state;
    this.state = printState(print, before, this.standing);
    if (isActive(this.state) && !isActive(before)) this.standing = seriousMessages(print);
    const signature = signatureRequired(print);
    if (signature === false) this.refusedUnsigned = false;
    const slots = materials(print);
    const filament = filamentState(print, this.model, this.context.errorText);
    if (filament.operation || filament.problem) this.begins(null);
    const capabilities = new Set<Capability>([
      ...this.capabilities,
      'slot-settings',
      'move',
      'bed-heat',
      // Which of two nozzles is meant cannot be told yet.
      ...(hasTwoNozzles(print, this.model) ? [] : (['load', 'filament-retry', 'extrude', 'nozzle-heat'] as const)),
    ]);
    if (slots.length > 1) capabilities.add('materials');
    if (slots.some((slot) => slot.slot !== EXTERNAL_SPOOL_SLOT)) capabilities.add('rfid');
    if (filament.changers.some((changer) => changer.drying)) capabilities.add('drying');
    const remaining = asNumber(print['mc_remaining_time']);
    const active = isActive(this.state);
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
      filament: { ...filament, operation: filament.operation ?? this.beginning },
      homed: homed(print),
      bedAxis: this.model.bedAxis,
      maxTemperatures: maxTemperatures(print, this.model),
      nozzleDiameter: nozzleDiameter(print),
      measuredGrams: null,
      // Its percentage is one of time: the start routine is more than half of a small print.
      progressIncludesStart: true,
      faults: faults(print, this.state, {
        errorText: this.context.errorText,
        isAsking: filament.problem?.answers.includes('abort'),
      }),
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
    if (started && withoutExtension(name) === withoutExtension(started.fileName)) {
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
        if (isActive(snapshot.state)) return { outcome: 'refused', reason: 'busy' };
        const hasAms = snapshot.materials.some((slot) => slot.slot !== EXTERNAL_SPOOL_SLOT);
        const start = startRequest(command, this.model, hasAms, externalSpoolId(this.report));
        this.starting = start.job;
        request = start.request;
      } else if (isControl(command)) request = controlRequest(command);
      else return await this.handle(command, snapshot);
      const result = await this.send(request);
      // Without an answer it may start after all.
      if (command.type === 'start' && (result.outcome === 'rejected' || result.outcome === 'unreachable'))
        this.starting = null;
      return result;
    } catch (error) {
      return { outcome: 'refused', reason: error instanceof PrinterError ? error.message : 'failed' };
    }
  }

  private async handle(command: HandlingCommand, snapshot: PrinterSnapshot): Promise<CommandResult> {
    const active = snapshot.materials.find((slot) => slot.active)?.slot ?? null;
    const result = await this.send(handlingRequest(command, this.report, active));
    const begun = () => command.type === 'home' || !!this.snapshot().filament.operation;
    // No answer and no sign of it in the reports: nobody knows whether it does anything.
    if (result.outcome === 'unconfirmed' && !begun()) return result;
    if (command.type === 'slot' && result.outcome === 'confirmed') {
      const reset = calibrationReset(command.slot, command.material, this.report);
      // The material is set either way; without an answer to this, only the old pressure value stays.
      if (reset) await this.send(reset);
    }
    const taken = result.outcome === 'confirmed' || result.outcome === 'unconfirmed';
    if (!taken || !LONG_COMMANDS.includes(command.type)) return result;
    if (!begun() && this.session) {
      this.begins({ step: 'working', slot: command.type === 'load' ? command.slot : active });
      this.update();
    }
    return { outcome: 'sent' };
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
    // The printer's own words stay out of it: only the number says something for sure.
    if (answer.errorCode === null) return { outcome: 'rejected' };
    return { outcome: 'rejected', refusal: refusalOf(answer.errorCode, this.context.errorText) };
  }

  listFiles(): Promise<PrinterFile[]> {
    return this.storage.list();
  }

  deleteFile(path: string): Promise<void> {
    return this.storage.remove(path);
  }

  uploadFile(localPath: string, fileName: string): Promise<string> {
    // The newer firmware refuses some paths: there the file travels under a plain name.
    return this.storage.upload(localPath, this.model.start === 'h2' ? storedName(fileName) : fileName);
  }

  jobMetadata(job: PrinterJob): Promise<FileMetadata | null> {
    const key = JSON.stringify([job.id, job.fileName, job.filePath]);
    if (this.metadata?.key !== key) {
      const entry = { key, value: readJobMetadata(this.storage, job).catch(() => null) };
      this.metadata = entry;
      // A file that is missing or cannot be read yet is asked for again next time.
      void entry.value.then((value) => {
        if (value === null && this.metadata === entry) this.metadata = null;
      });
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
