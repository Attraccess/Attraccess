// The plugin's backend (`/api/printers/*`) and the few host reads the pages need.
import type { PlateType } from '../../shared/slicer/options';
import { createPluginApiClient, PluginApiError } from '@attraccess/plugins-frontend-sdk';
import type { Axis, Heater } from '../../shared/filament/limits';

/** Open on purpose: the pages know no brand, everything about one comes from `/setup`. */
export type DriverId = string;
export type PrinterState = 'idle' | 'preparing' | 'printing' | 'paused' | 'finished' | 'cancelled' | 'failed' | 'error';
export type Capability =
  | 'pause'
  | 'cancel'
  | 'start'
  | 'upload'
  | 'files'
  | 'camera'
  | 'light'
  | 'materials'
  | 'load'
  | 'slot-settings'
  | 'rfid'
  | 'drying'
  | 'filament-retry'
  | 'extrude'
  | 'move'
  | 'nozzle-heat'
  | 'bed-heat';
export type NoSessionAction = 'none' | 'notify' | 'pause';
export type TestResultCode = 'ok' | 'status_only' | 'auth_failed' | 'unreachable' | 'wrong_device';
export type PrintResult = 'finished' | 'cancelled' | 'failed' | 'unknown';
export type FieldKey = 'host' | 'port' | 'serial' | 'accessCode' | 'apiKey' | 'username' | 'password';

export interface Localized {
  en: string;
  de?: string;
}

export interface SetupField {
  key: FieldKey;
  label: Localized;
  help?: Localized;
  type: 'text' | 'password' | 'number';
  required: boolean;
  secret?: boolean;
}

export interface DriverSetup {
  id: DriverId;
  name: string;
  /** Which printers this is for, in a few words. */
  description: Localized;
  /** What to do before the printer can be added. */
  steps: Localized[];
  /** What to do when only the status can be read. */
  statusOnlyHelp: Localized;
  setup: SetupField[];
  fileExtensions: string[];
  authorize: boolean;
}

export interface FoundPrinter {
  driver: DriverId;
  name: string;
  host: string;
  port: number | null;
  serial: string | null;
  model: string | null;
}

export interface TestResult {
  result: TestResultCode;
  serial: string | null;
  name: string | null;
  model: string | null;
  certificate?: string | null;
}

export interface PrinterInput {
  driver?: DriverId;
  name?: string;
  host?: string;
  port?: number | null;
  serial?: string;
  username?: string;
  accessCode?: string;
  apiKey?: string;
  password?: string;
  certificate?: string | null;
}

export interface AdminPrinter {
  id: number;
  name: string;
  driver: DriverId;
  host: string;
  port: number | null;
  serial: string | null;
  username: string | null;
  model: string | null;
  storedSecrets: string[];
  certificate: string | null;
  certificateChanged: boolean;
  online: boolean;
  controllable: boolean;
  capabilities: Capability[];
  state: PrinterState | null;
  resourceId: number | null;
  membersControl: boolean;
  membersUpload: boolean;
  membersCamera: boolean;
  noSessionAction: NoSessionAction;
  blockOnError: boolean;
  blockOnOffline: boolean;
}

export type PrinterSettingsPatch = Partial<
  Pick<
    AdminPrinter,
    | 'resourceId'
    | 'membersControl'
    | 'membersUpload'
    | 'membersCamera'
    | 'noSessionAction'
    | 'blockOnError'
    | 'blockOnOffline'
  >
>;

export interface PrinterListItem {
  id: number;
  name: string;
  driver: DriverId;
  resourceId: number | null;
}

export interface Rights {
  manager: boolean;
  hasSession: boolean;
  control: boolean;
  cancel: boolean;
  upload: boolean;
  start: boolean;
  camera: boolean;
  details: boolean;
  /** Whether a session on the machine would be accepted from this person. */
  mayStartSession: boolean;
  /** False: the printer settings leave a member nothing more to do with a session. */
  sessionHelps?: boolean;
  /** Whether the person could start prints with a session. */
  mayPrint: boolean;
}

export interface MaterialSlot {
  slot: number;
  name: string;
  type: string | null;
  color: string | null;
  loaded: boolean;
  /** Its filament is in the print head. */
  active?: boolean;
  remainingPercent?: number | null;
  remainingGrams?: number | null;
  /** The printer knows the spool by its tag: material and colour cannot be changed. */
  identified?: boolean;
  /** The changer it belongs to. */
  changer?: number | null;
  drying?: { temperature: number; hours: number } | null;
}

export type FilamentStep =
  'heating' | 'cutting' | 'loading' | 'unloading' | 'purging' | 'reading' | 'switching' | 'homing' | 'working';

export interface MaterialChanger {
  id: number;
  name: string;
  humidityPercent: number | null;
  temperature: number | null;
  /** Null: it cannot dry. */
  drying: {
    active: boolean;
    minutesLeft: number | null;
    maxTemperature: number;
    blocked: 'power' | 'filament' | 'other' | null;
  } | null;
}

export interface FilamentState {
  operation: { step: FilamentStep; slot: number | null } | null;
  changers: MaterialChanger[];
  /** `waiting`: the printer waits for somebody. `failed`: the last operation did not work. */
  problem: {
    code: 'waiting' | 'failed';
    text: Localized | null;
    url?: Localized;
    advice?: Localized;
    /** What the printer can be told about it. */
    answers: ('retry' | 'done' | 'abort')[];
  } | null;
}

/** One command for filament, movement or temperature, as `POST /:id/operations` takes it. */
export type PrinterOperation =
  | { action: 'load'; slot?: number }
  | { action: 'unload' | 'retry' | 'done' | 'abort' | 'home' }
  | { action: 'slot'; slot: number; material: string; color: string }
  | { action: 'rfid'; slot: number }
  | { action: 'dry'; changer: number; celsius: number; hours: number }
  | { action: 'dry-stop'; changer: number }
  | { action: 'extrude'; millimetres: number }
  | { action: 'move'; axis: Axis; millimetres: number }
  | { action: 'temperature'; heater: Heater; celsius: number };

export interface MachineView {
  printerId: number;
  name: string;
  online: boolean;
  state: PrinterState | null;
  /** A start is under way: the file is being sent to the printer, or the printer never confirmed the start. */
  starting: 'sending' | 'unconfirmed' | null;
  progress: number | null;
  remainingSeconds: number | null;
  rights: Rights;
  controllable: boolean;
  capabilities: Capability[];
  fileExtensions: string[];
  fileName: string | null;
  layer: number | null;
  totalLayers: number | null;
  temperatures: {
    nozzle: number | null;
    nozzleTarget: number | null;
    bed: number | null;
    bedTarget: number | null;
    chamber: number | null;
  } | null;
  light: boolean | null;
  materials: MaterialSlot[];
  filament: FilamentState;
  /** Whether the printer knows where its axes are; null when it does not say. */
  homed: boolean | null;
  /** The axis along which the bed moves instead of the print head. */
  bedAxis: 'y' | 'z' | null;
  maxTemperatures: Record<Heater, number | null>;
  /** Diameter of the nozzle the printer says it has. */
  nozzleDiameter: number | null;
  usedGrams: number | null;
  estimated: boolean;
  faults: { severity: 'info' | 'warning' | 'serious'; text: Localized; url?: Localized }[];
}

export interface OverviewEntry {
  printerId: number;
  resourceId: number;
  resourceName: string;
  name: string;
  online: boolean;
  state: PrinterState | null;
  progress: number | null;
  remainingSeconds: number | null;
}

export interface Plate {
  plate: number;
  grams: number | null;
  durationSeconds: number | null;
  filaments: { index: number; type: string | null; color: string | null; grams: number | null }[];
  hasPreview: boolean;
  /** What it was sliced for, as far as known. */
  nozzle: number | null;
  plateType: PlateType | null;
  suggestedMapping: number[] | null;
}

export interface PrinterFile {
  id: number;
  name: string;
  sizeBytes: number;
  /** Whose file it is; only told to managers. */
  uploader?: { id: number; username: string } | null;
  printerModel: string | null;
  createdAt: string;
  plates: Plate[];
  /** The file of the slicer it was sliced from; null for an uploaded one. */
  projectId: number | null;
  /** Set when the file or the printer's settings changed since it was sliced. */
  outdated: 'model' | 'printer' | null;
  /** What deleting it from this printer does on the others that offer it; null when there are none. */
  elsewhere: 'deleted' | 'kept' | null;
}

export interface PrintItem {
  id: number;
  fileName: string;
  userName: string | null;
  hasUser: boolean;
  hasSession: boolean;
  result: PrintResult | null;
  /** What the printer is doing with a print that has no result yet. */
  state?: PrinterState | null;
  progress: number | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  grams: number | null;
  measured: boolean;
}

export interface PluginSettings {
  retentionDays: number | null;
  maxUploadMb: number;
}

/** A refusal of the plugin's API with its stable `code`. */
export class PrintersApiError extends PluginApiError {
  constructor(
    message: string,
    status: number,
    readonly code?: string,
    readonly result?: TestResultCode,
    readonly text?: Localized,
    /** A page that explains it. */
    readonly help?: Localized,
  ) {
    super(message, status);
    this.name = 'PrintersApiError';
  }
}

export const client = createPluginApiClient('/api/printers');
const host = createPluginApiClient('');

/** The refusal an answer that is not `ok` stands for. */
export async function refusalOf(response: Response): Promise<PrintersApiError> {
  let parsed: { message?: string; code?: string; result?: TestResultCode; text?: Localized; help?: Localized } = {};
  try {
    parsed = JSON.parse(await response.text()) ?? {};
  } catch {
    // Not JSON: the status says enough.
  }
  const { status } = response;
  const unexplained: Localized = {
    en: `Request failed (HTTP ${status}).`,
    de: `Die Anfrage ist fehlgeschlagen (HTTP ${status}).`,
  };
  return new PrintersApiError(
    parsed.message ?? unexplained.en,
    status,
    parsed.code,
    parsed.result,
    // A fault of the server says nothing a person could use, and only in English.
    parsed.text ?? (parsed.message === undefined || (status >= 500 && !parsed.code) ? unexplained : undefined),
    parsed.help,
  );
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await client.fetch(path, init);
  if (!response.ok) throw await refusalOf(response);
  const body = await response.text();
  return (body ? JSON.parse(body) : null) as T;
}

export const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const fetchSetup = () => request<DriverSetup[]>('/setup');
export const fetchPrinterList = () => request<PrinterListItem[]>('/list');
export const discoverPrinters = () => request<FoundPrinter[]>('/discover', { method: 'POST' });
export const testPrinter = (input: PrinterInput & { printerId?: number }) =>
  request<TestResult>('/test', json('POST', input));
export const addPrinter = (input: PrinterInput) => request<AdminPrinter>('', json('POST', input));
export const fetchPrinter = (id: number) => request<AdminPrinter>(`/${id}/connection`);
export const updatePrinter = (id: number, input: PrinterInput) =>
  request<AdminPrinter>(`/${id}/connection`, json('PUT', input));
export const updatePrinterSettings = (id: number, patch: PrinterSettingsPatch) =>
  request<AdminPrinter>(`/${id}/settings`, json('PUT', patch));
export const startAuthorization = (driver: DriverId, address: { host: string; port: number | null }) =>
  request<{ token: string | null; confirmUrl: string | null }>(
    '/authorize/start',
    json('POST', { driver, ...address }),
  );
export const pollAuthorization = (driver: DriverId, address: { host: string; port: number | null }, token: string) =>
  request<{ status: 'pending' | 'granted' | 'denied'; apiKey?: string }>(
    '/authorize/poll',
    json('POST', { driver, ...address, token }),
  );
export const fetchPluginSettings = () => request<PluginSettings>('/settings');
export const savePluginSettings = (settings: PluginSettings) =>
  request<PluginSettings>('/settings', json('PUT', settings));

export const fetchMachineView = (resourceId: number) => request<MachineView | null>(`/resources/${resourceId}`);
export const fetchOverview = (resourceIds?: number[]) =>
  request<OverviewEntry[]>(`/overview${resourceIds ? `?resourceIds=${resourceIds.join(',')}` : ''}`);
export const sendCommand = (id: number, action: 'pause' | 'resume' | 'cancel' | 'light', on?: boolean) =>
  request<null>(`/${id}/commands`, json('POST', { action, on }));
/** `sent`: it takes longer, the state of the printer tells the rest. */
export const operatePrinter = (id: number, operation: PrinterOperation) =>
  request<{ result: 'done' | 'sent' }>(`/${id}/operations`, json('POST', operation));
export const startPrint = (
  id: number,
  body: { fileId: number; plate: number; materialMapping?: number[]; bedConfirmed: boolean },
) => request<{ result: 'started' | 'sending' }>(`/${id}/start`, json('POST', body));
export const fetchFiles = (id: number) => request<PrinterFile[]>(`/${id}/files`);
export const uploadFile = (id: number, file: File) =>
  request<PrinterFile>(`/${id}/files?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });
export const deleteFile = (id: number, fileId: number) => request<null>(`/${id}/files/${fileId}`, { method: 'DELETE' });
export const previewUrl = (id: number, fileId: number, plate: number) =>
  client.url(`/${id}/files/${fileId}/preview/${plate}`);
export const cameraUrl = (id: number, tick: number) => client.url(`/${id}/camera`, { t: tick });
export const fetchPrints = (id: number, query: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value));
  return request<{ total: number; items: PrintItem[] }>(`/${id}/prints?${params}`);
};
export const fetchPrintUsers = (id: number) => request<{ id: number; name: string }[]>(`/${id}/print-users`);

export const fetchResource = (resourceId: number) =>
  host.request<{ id: number; name: string }>(`/api/resources/${resourceId}`);
/** The person's own session first. `autoEndAt` includes the maximum of the machine, the estimate and extensions. */
export const fetchActiveSession = (resourceId: number) =>
  host.request<{ usage: { autoEndAt: string | null } | null }>(`/api/resources/${resourceId}/usage/active`);
