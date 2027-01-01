// The one seam between the plugin and a printer brand. Everything above this file (provider, pages, storage, reader)
// works with these types only; a further brand is one more `PrinterDriver`.
import type { DeviceActionOutcome, DeviceText } from '@attraccess/plugins-backend-sdk';
import type { Axis, Heater } from '../../shared/filament/limits';

export const DRIVER_IDS = ['bambu', 'prusalink', 'octoprint', 'moonraker'] as const;
export type DriverId = (typeof DRIVER_IDS)[number];

/** Being unreachable is not a print state: see `PrinterSnapshot.online`. */
export const PRINTER_STATES = [
  'idle',
  'preparing',
  'printing',
  'paused',
  'finished',
  'cancelled',
  'failed',
  'error',
] as const;
export type PrinterState = (typeof PRINTER_STATES)[number];

/** A job is under way. */
export const ACTIVE_STATES: readonly PrinterState[] = ['preparing', 'printing', 'paused'];
export const isActive = (state: PrinterState | null): boolean => state !== null && ACTIVE_STATES.includes(state);

export type Capability =
  | 'pause'
  | 'cancel'
  | 'start'
  | 'upload'
  | 'files'
  | 'camera'
  | 'light'
  /** Several slots: a print start takes a `materialMapping`. */
  | 'materials'
  /** Load and unload filament. */
  | 'load'
  /** Tell the printer the material and colour of a slot. */
  | 'slot-settings'
  /** Read the tag of a spool again. */
  | 'rfid'
  | 'drying'
  /** Go on after a filament problem with "retry", "done" and "abort". */
  | 'filament-retry'
  | 'extrude'
  /** Home and move the axes. */
  | 'move'
  | 'nozzle-heat'
  | 'bed-heat';

export interface SetupField {
  key: 'host' | 'port' | 'serial' | 'accessCode' | 'apiKey' | 'username' | 'password';
  label: DeviceText;
  help?: DeviceText;
  type: 'text' | 'password' | 'number';
  required: boolean;
  /** Stored encrypted, never returned by the API. */
  secret?: boolean;
}

/** How to reach one printer. `options` are not secret, `secrets` are plain text here and stored encrypted. */
export interface DriverConfig {
  /** Host name or IP address, without scheme and port. */
  host: string;
  /** Null: the brand's usual port. */
  port: number | null;
  /** `serial`, `username`. */
  options: Record<string, string>;
  /** `accessCode`, `apiKey`, `password`. */
  secrets: Record<string, string>;
  /** SHA-256 fingerprint (upper case hex with colons) of the certificate remembered when the printer was added. */
  pinnedCertificate: string | null;
}

export interface PrinterTemperatures {
  nozzle: number | null;
  nozzleTarget: number | null;
  bed: number | null;
  bedTarget: number | null;
  chamber: number | null;
}

export { EXTERNAL_SPOOL_SLOT } from '../../shared/slicer/colors';

export interface MaterialSlot {
  /** Position as the printer counts it, starting at 0; the value used in `materialMapping`. */
  slot: number;
  /** For example `A1` or `External spool`. */
  name: string;
  /** `PLA`, `PETG` and so on; null when the printer does not say. */
  type: string | null;
  /** `#rrggbb`; null when unknown. */
  color: string | null;
  loaded: boolean;
  /** Its filament is in the print head. */
  active?: boolean;
  remainingPercent?: number | null;
  remainingGrams?: number | null;
  /** The printer knows the spool by its tag: material and colour cannot be changed. */
  identified?: boolean;
  /** The changer it belongs to, see `FilamentState.changers`. */
  changer?: number | null;
  /** How the spool is dried, as the printer reports it. */
  drying?: { temperature: number; hours: number } | null;
  /** The maker's number of the filament (`GFA01`), when the printer reads or was told one. */
  filamentId?: string;
}

export const FILAMENT_STEPS = [
  'heating',
  'cutting',
  'loading',
  'unloading',
  'purging',
  'reading',
  'switching',
  'homing',
  'working',
] as const;
export type FilamentStep = (typeof FILAMENT_STEPS)[number];

/** What the changer or the filament path does at the moment. */
export interface FilamentOperation {
  step: FilamentStep;
  slot: number | null;
}

export interface ChangerDrying {
  active: boolean;
  minutesLeft: number | null;
  maxTemperature: number;
  /** Why drying cannot begin now. */
  blocked: 'power' | 'filament' | 'other' | null;
}

export interface MaterialChanger {
  id: number;
  name: string;
  humidityPercent: number | null;
  temperature: number | null;
  /** Null: it cannot dry. */
  drying: ChangerDrying | null;
}

export interface FilamentProblem {
  /** `waiting`: the printer waits for somebody. `failed`: the last operation did not work. */
  code: 'waiting' | 'failed';
  /** What the printer says; null when it says nothing. */
  text: DeviceText | null;
  url?: DeviceText;
  /** What to do, where the plugin knows it. */
  advice?: DeviceText;
  /** What can be answered: another try, that filament has come out, or the end of the change. */
  answers: readonly FilamentAnswer[];
}

export type FilamentAnswer = 'retry' | 'done' | 'abort';

export interface FilamentState {
  operation: FilamentOperation | null;
  changers: MaterialChanger[];
  problem: FilamentProblem | null;
}

/** The fault of a printer that is not reached because it shows another certificate; current while it is offline. */
export const CERTIFICATE_CHANGED_FAULT = 'certificate_changed';

export interface PrinterFault {
  code: string;
  /** `serious`: the printer stopped or cannot print until somebody acts. It blocks the machine. */
  severity: 'info' | 'warning' | 'serious';
  text: DeviceText;
  /** A page that explains the fault. */
  url?: DeviceText;
}

/** What a printer or its firmware says in one language only. */
export const sameText = (text: string): DeviceText => ({ en: text, de: text });

export interface PrinterJob {
  /** Stable across reconnects when the printer has such an id, else null. */
  id: string | null;
  /** File name without folders, with extension when the printer tells it. */
  fileName: string;
  /** The path to hand to `execute({ type: 'start' })` or `jobMetadata`, when known. */
  filePath: string | null;
}

export interface PrinterSnapshot {
  /**
   * The printer answers. While false every value below is the last known one. A computer beside the printer that
   * answers for a printer that is switched off (OctoPrint, Klipper) counts as offline too.
   */
  online: boolean;
  /** Null until the printer told it. */
  state: PrinterState | null;
  /** 0 to 100. */
  progress: number | null;
  remainingSeconds: number | null;
  elapsedSeconds: number | null;
  layer: number | null;
  totalLayers: number | null;
  job: PrinterJob | null;
  temperatures: PrinterTemperatures;
  light: boolean | null;
  materials: MaterialSlot[];
  filament: FilamentState;
  /** Whether the printer knows where its axes are; null when it does not say. */
  homed: boolean | null;
  /** The axis along which the bed moves instead of the print head; null when unknown. */
  bedAxis: 'y' | 'z' | null;
  /** The highest temperatures the printer allows, as far as it tells them. */
  maxTemperatures: Record<Heater, number | null>;
  /** Diameter of the fitted nozzle in mm, when the printer tells it. */
  nozzleDiameter?: number | null;
  /** Grams used by the current (or just ended) job as measured by the printer itself. Null when it cannot measure. */
  measuredGrams: number | null;
  /** `progress` also counts heating and calibrating, so material is estimated from where printing began. */
  progressIncludesStart?: boolean;
  faults: PrinterFault[];
  /** False: the printer only reports its status; pause, cancel, start and light are refused. */
  controllable: boolean;
  capabilities: ReadonlySet<Capability>;
  /** Brand specific, namespaced by the driver id, never used outside the diagnostics view. No secrets. */
  diagnostics: Record<string, string | number | boolean | null>;
}

export const EMPTY_TEMPERATURES: PrinterTemperatures = {
  nozzle: null,
  nozzleTarget: null,
  bed: null,
  bedTarget: null,
  chamber: null,
};

export const NO_FILAMENT_STATE: FilamentState = { operation: null, changers: [], problem: null };

/** What a brand that says nothing about filament and movement reports. */
export const NO_HANDLING: Pick<PrinterSnapshot, 'filament' | 'homed' | 'bedAxis' | 'maxTemperatures'> = {
  filament: NO_FILAMENT_STATE,
  homed: null,
  bedAxis: null,
  maxTemperatures: { nozzle: null, bed: null },
};

/** What an offline printer said last is history, not a current fault. */
export const currentFaults = (snapshot: PrinterSnapshot): PrinterFault[] =>
  snapshot.online ? snapshot.faults : snapshot.faults.filter((fault) => fault.code === CERTIFICATE_CHANGED_FAULT);

export const offlineSnapshot = (capabilities: ReadonlySet<Capability> = new Set()): PrinterSnapshot => ({
  online: false,
  state: null,
  progress: null,
  remainingSeconds: null,
  elapsedSeconds: null,
  layer: null,
  totalLayers: null,
  job: null,
  temperatures: { ...EMPTY_TEMPERATURES },
  light: null,
  materials: [],
  ...NO_HANDLING,
  measuredGrams: null,
  faults: [],
  controllable: false,
  capabilities,
  diagnostics: {},
});

export interface PrinterFile {
  /** What `execute({ type: 'start' })` and `deleteFile` take. */
  path: string;
  name: string;
  sizeBytes: number | null;
  modifiedAt: string | null;
}

export interface FileMetadata {
  /** Filament the whole file needs, in grams. */
  grams: number | null;
  durationSeconds: number | null;
  /** `PLA`, `PETG`. */
  materialType: string | null;
  /** Printer model the file was sliced for, as the slicer names it. */
  printerModel: string | null;
}

export interface CameraImage {
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: Buffer;
}

/** Commands somebody gives at the printer: filament, movement and temperatures. Checked by `control/operations.ts`. */
export type HandlingCommand =
  /** Brings the filament of the slot to the print head, after taking out what is there. Null: a printer without slots. */
  | { type: 'load'; slot: number | null }
  | { type: 'unload' }
  /** `material` is a name of `FILAMENTS`, `color` is `#rrggbb`. */
  | { type: 'slot'; slot: number; material: string; color: string }
  | { type: 'rfid'; slot: number }
  | { type: 'dry'; changer: number; temperature: number; hours: number }
  | { type: 'dry-stop'; changer: number }
  | { type: 'retry' }
  | { type: 'done' }
  | { type: 'abort' }
  /** Negative: back out of the nozzle. */
  | { type: 'extrude'; millimetres: number }
  | { type: 'home' }
  /** In the printer's coordinates, whichever part moves: +Z takes nozzle and bed apart. */
  | { type: 'move'; axis: Axis; millimetres: number }
  /** 0: off. */
  | { type: 'temperature'; heater: Heater; celsius: number };

export type PrinterCommand =
  | HandlingCommand
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel' }
  | { type: 'light'; on: boolean }
  | {
      type: 'start';
      /** A path as `listFiles` or `uploadFile` gave it. */
      path: string;
      /** The file's own name, when it is stored under another one. */
      name?: string;
      /** Plate inside a 3MF, starting at 1. */
      plate?: number;
      /** Per filament of the file (in file order) the printer slot to take it from; -1 when unused. */
      materialMapping?: number[];
    };

export interface CommandResult {
  outcome: DeviceActionOutcome;
  /** A code of `provider/reasons.ts` or a sentence; never a secret, address or credential. */
  reason?: string | null;
  /** Which error the printer refused with, when it names one. */
  refusal?: PrinterRefusal;
}

export interface PrinterRefusal {
  /** As the printer shows it, for example `0500-4002`. */
  code: string;
  /** The maker's explanation; null when it is not known. */
  text: DeviceText | null;
  /** A page about the maker's error codes. */
  url: DeviceText;
}

export interface FoundPrinter {
  driver: DriverId;
  name: string;
  host: string;
  port: number | null;
  serial: string | null;
  model: string | null;
}

export const TEST_RESULTS = ['ok', 'status_only', 'auth_failed', 'unreachable', 'wrong_device'] as const;
export type TestResultCode = (typeof TEST_RESULTS)[number];

export interface TestResult {
  result: TestResultCode;
  /** Stable identity of the physical printer (serial number or hardware id), when the printer tells one. */
  serial: string | null;
  name: string | null;
  model: string | null;
  /** The certificate the printer showed, for brands that pin it. */
  certificate?: string | null;
}

export interface DriverLogger {
  debug(message: string): void;
  warn(message: string): void;
}

export interface DriverTiming {
  /** Poll interval while printing and while idle, in ms (polling drivers). */
  pollActiveMs: number;
  pollIdleMs: number;
  /** First and longest wait between reconnects, in ms. */
  retryMinMs: number;
  retryMaxMs: number;
  /** Longest wait for one request or command, in ms. */
  requestTimeoutMs: number;
  /** A push driver that heard nothing for this long calls the printer offline, in ms. */
  silenceMs: number;
}

export const DEFAULT_TIMING: DriverTiming = {
  pollActiveMs: 5000,
  pollIdleMs: 15_000,
  retryMinMs: 2000,
  retryMaxMs: 60_000,
  requestTimeoutMs: 8000,
  silenceMs: 30_000,
};

export interface DriverContext {
  logger: DriverLogger;
  timing: DriverTiming;
  /** The maker's text for an error number in upper case hex, when Attraccess knows it. */
  errorText?(code: string): DeviceText | null;
}

export interface PrinterConnection {
  /** The latest snapshot; `offlineSnapshot()` before the printer was heard. */
  snapshot(): PrinterSnapshot;
  /** Does it once. Never repeats a command by itself. Never throws. */
  execute(command: PrinterCommand): Promise<CommandResult>;
  /** Printable files stored on the printer. Throws `PrinterError` when it cannot be asked. */
  listFiles(): Promise<PrinterFile[]>;
  deleteFile(path: string): Promise<void>;
  /**
   * Stores a local file on the printer under `fileName` (already a safe name, unicode kept) and answers with the path
   * to start it. Overwrites an existing file of that name. Throws `PrinterError`.
   */
  uploadFile(localPath: string, fileName: string): Promise<string>;
  /** What the printer (or the file on it) says about a job; null when nothing is known. */
  jobMetadata(job: PrinterJob): Promise<FileMetadata | null>;
  /** One current camera picture; null when there is no camera. At most `MAX_CAMERA_BYTES`. */
  cameraSnapshot(): Promise<CameraImage | null>;
  /** Stops all timers and connections. No sink call follows. */
  close(): Promise<void>;
}

export const MAX_CAMERA_BYTES = 4 * 1024 * 1024;

export interface PrinterDriver {
  id: DriverId;
  /** Brand name as shown, for example `Klipper`. */
  name: string;
  /** Which printers this is for, in a few words. */
  description: DeviceText;
  /** What to do on the printer before it can be added. */
  steps: readonly DeviceText[];
  /** What to do when the printer can only be watched. */
  statusOnlyHelp: DeviceText;
  /** The port used when none is entered; null when the brand uses fixed ones. */
  defaultPort: number | null;
  setup: SetupField[];
  /** Lower case extensions with dot that can be printed, longest first. */
  fileExtensions: readonly string[];
  discover?(timeoutMs: number): Promise<FoundPrinter[]>;
  /** Connects once, checks credentials and control, and disconnects. Never throws. */
  test(config: DriverConfig, context: DriverContext): Promise<TestResult>;
  /** Connects and keeps the connection; `sink` gets every change. Reconnects by itself with backoff. */
  connect(config: DriverConfig, context: DriverContext, sink: (snapshot: PrinterSnapshot) => void): PrinterConnection;
  /**
   * The brand's own way to get an API key by confirming on the printer (OctoPrint Application Keys). `start` gives a
   * token and the page to confirm on; `poll` answers until the user decided.
   */
  authorize?: {
    start(config: DriverConfig, context: DriverContext): Promise<{ token: string; confirmUrl: string | null } | null>;
    poll(
      config: DriverConfig,
      token: string,
      context: DriverContext,
    ): Promise<{ status: 'pending' | 'denied' } | { status: 'granted'; apiKey: string }>;
  };
}

/** A failure with a stable `code`; its message never carries credentials or the printer's raw answer. */
export class PrinterError extends Error {
  constructor(
    readonly code: 'unreachable' | 'auth_failed' | 'rejected' | 'not_supported' | 'invalid' | 'timeout',
    message: string = code,
  ) {
    super(message);
    this.name = 'PrinterError';
  }
}
