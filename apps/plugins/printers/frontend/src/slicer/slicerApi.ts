// The slicer routes of the plugin's backend.
import type {
  JobView,
  LibraryEntry,
  NozzleProfiles,
  PlateObject,
  ProfileRef,
  ProjectHead,
  ProjectView,
  SliceChoices,
  SlicedFileView,
  SlicerContext,
  SlicerOverview,
  SlicerPrinter,
  SlicingSetup,
  FilePrinterState,
  WriteIds,
} from '../../../shared/slicer/types';
import { client, json, refusalOf, request } from '../api';

export const fetchSlicer = (printerId: number) => request<SlicerContext | null>(`/${printerId}/slicer`);
/** Whether a page may offer to slice for the printer: not while a profile of its setup is removed. */
export const canSlice = (context: SlicerContext | null | undefined): boolean => !!context && !context.profileMissing;
/** The printing profiles and filaments that go with one nozzle of the printer. */
export const fetchProfiles = (printerId: number, nozzle: string) =>
  request<NozzleProfiles>(`/${printerId}/slicer/profiles?${new URLSearchParams({ nozzle })}`);
export const fetchOverview = () => request<SlicerOverview>('/slicer/overview');
export const fetchLibrary = (everybody: boolean) =>
  request<LibraryEntry[]>(`/slicer/library${everybody ? '?all=true' : ''}`);

const body = (file: File | Blob | null): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/octet-stream' },
  body: file,
});

/** A new file from a model; `printerId`: the printer it was brought for. */
export const createFile = (file: File, printerId?: number) =>
  request<{ id: number }>(
    `/slicer/library?${new URLSearchParams({ name: file.name, ...(printerId ? { printer: String(printerId) } : {}) })}`,
    body(file),
  );

const filePath = (fileId: number) => `/slicer/library/${fileId}`;
const on = (printerId: number) => `?printer=${printerId}`;

export const fetchHead = (fileId: number) => request<ProjectHead>(filePath(fileId));
export type PrinterStanding = SlicerPrinter & Pick<FilePrinterState, 'state' | 'reason'>;
export const fetchStandings = (fileId: number) => request<PrinterStanding[]>(`${filePath(fileId)}/printers`);
export const deleteModel = (fileId: number) => request<null>(filePath(fileId), { method: 'DELETE' });

export const fetchFileOn = (fileId: number, printerId: number) =>
  request<ProjectView>(`${filePath(fileId)}/view${on(printerId)}`);
/**
 * `write`: an id for this upload; `seen`: the write known of what all printers share, see `shared/slicer/revision`;
 * `keep`: models that may be put back although no object uses them.
 */
export const addModel = (
  fileId: number,
  printerId: number,
  file: File,
  { write, seen, keep }: { write: string; seen: string | null; keep: string[] },
) =>
  request<ProjectView>(
    `${filePath(fileId)}/models?${new URLSearchParams({
      name: file.name,
      printer: String(printerId),
      write,
      ...(seen ? { seen } : {}),
      ...(keep.length ? { keep: keep.join() } : {}),
    })}`,
    body(file),
  );

export interface FileChange {
  name?: string;
  objects?: PlateObject[];
  choices?: SliceChoices;
  /** What the change starts from. */
  revision?: string;
  /** An id for this change, and those of the changes before it that got no answer. */
  writeId?: string;
  unanswered?: string[];
  /** The parts in which one of those holds something else than this change. */
  differs?: (keyof WriteIds)[];
}

export const saveFile = (fileId: number, printerId: number, patch: FileChange, init: RequestInit = {}) =>
  request<ProjectView>(`${filePath(fileId)}${on(printerId)}`, { ...json('PATCH', patch), ...init });

/** Refused when the file is no longer the one of `revision`. `picture` shows the plate in the file list. */
export const sliceFile = (fileId: number, printerId: number, revision: string, picture: Blob | null) =>
  request<JobView>(
    `${filePath(fileId)}/slice?${new URLSearchParams({ printer: String(printerId), revision })}`,
    body(picture),
  );
export const fetchJob = (fileId: number, printerId: number) =>
  request<JobView | null>(`${filePath(fileId)}/job${on(printerId)}`);
export const cancelJob = (fileId: number, jobId: number) =>
  request<null>(`${filePath(fileId)}/jobs/${jobId}`, { method: 'DELETE' });

/* Already sliced files. */
export const uploadSliced = (file: File) =>
  request<SlicedFileView>(`/slicer/sliced?${new URLSearchParams({ name: file.name })}`, body(file));
export const fetchSliced = (fileId: number) => request<SlicedFileView>(`/slicer/sliced/${fileId}`);
export const saveSlicedPrinters = (fileId: number, printerIds: number[]) =>
  request<SlicedFileView>(`/slicer/sliced/${fileId}/printers`, json('PUT', { printerIds }));
export const deleteSliced = (fileId: number) => request<null>(`/slicer/sliced/${fileId}`, { method: 'DELETE' });

async function binary(path: string): Promise<ArrayBuffer> {
  const response = await client.fetch(path);
  if (!response.ok) throw await refusalOf(response);
  return response.arrayBuffer();
}

export const fetchMesh = (fileId: number, meshId: string) => binary(`${filePath(fileId)}/meshes/${meshId}`);
export const fetchToolpath = (fileId: number, printerId: number, jobId: number, low: boolean) =>
  binary(`${filePath(fileId)}/jobs/${jobId}/toolpath${on(printerId)}${low ? '&detail=low' : ''}`);

export interface SlicerSettingsView {
  url: string | null;
  tokenConfigured: boolean;
  source: 'deployment' | 'settings';
  deploymentProblem: string | null;
  concurrency: number;
  timeoutMinutes: number;
  maxModelMb: number;
  retentionDays: number | null;
}

export interface SlicerStatus {
  state:
    | 'connected'
    | 'not_configured'
    | 'settings_invalid'
    | 'unauthorized'
    | 'unreachable'
    | 'certificate'
    | 'incompatible';
  orcaslicer: string | null;
}

export interface MachineProfile {
  vendor: string;
  name: string;
  model: string;
  nozzle: number;
  defaultProcess: string | null;
  defaultFilaments: string[];
}

/** What fits one printer profile. Of an own printer profile only the server knows the nozzle. */
export interface MachineOptions {
  diameter: number;
  standardProcess: string | null;
  usualFilaments: string[];
  processes: { key: string; name: string; ref: ProfileRef; layerHeight: number | null }[];
  filaments: { key: string; name: string; type: string | null }[];
}

export interface ImportedProfile {
  id: number;
  kind: 'machine' | 'process' | 'filament';
  name: string;
}

export interface SlicingView {
  membersMaySlice: boolean;
  membersAdvanced: boolean;
  setup: SlicingSetup | null;
  suggestion?: MachineProfile | null;
  /** Nothing can be set up: slicing for two nozzles is not supported yet. */
  hasTwoNozzles?: boolean;
}

export type { ProfileRef };

export const fetchSlicerSettings = () => request<SlicerSettingsView>('/slicer/settings');
export const saveSlicerSettings = (
  patch: Partial<Omit<SlicerSettingsView, 'tokenConfigured' | 'source' | 'deploymentProblem'>> & {
    token?: string;
  },
) => request<SlicerSettingsView>('/slicer/settings', json('PUT', patch));
export const fetchSlicerStatus = () => request<SlicerStatus>('/slicer/status');
export const fetchMachineProfiles = () => request<MachineProfile[]>('/slicer/machines');
export const fetchMachineOptions = (machine: ProfileRef) =>
  request<MachineOptions>(
    `/slicer/options?${new URLSearchParams(
      machine.source === 'imported'
        ? { imported: String(machine.id) }
        : { vendor: machine.vendor, machine: machine.name },
    )}`,
  );
export const fetchImportedProfiles = () => request<ImportedProfile[]>('/slicer/profiles');
export const importProfile = (content: string) =>
  request<ImportedProfile>('/slicer/profiles', json('POST', { content }));
export const deleteProfile = (id: number) => request<null>(`/slicer/profiles/${id}`, { method: 'DELETE' });
export const fetchSlicing = (printerId: number) => request<SlicingView>(`/${printerId}/slicing`);
export const saveSlicing = (printerId: number, patch: Partial<Omit<SlicingView, 'suggestion' | 'hasTwoNozzles'>>) =>
  request<SlicingView>(`/${printerId}/slicing`, json('PUT', patch));

/**
 * Where the slicer page lives: the files, or one of them, with the printer it is opened for. `from` is the resource the
 * person came from, so that "back" leads there again.
 */
export function slicerPath(fileId?: number, printerId?: number | null, from?: number | null): string {
  const query = new URLSearchParams();
  if (printerId) query.set('printer', String(printerId));
  if (from) query.set('from', String(from));
  const path = `/printer-slicer${fileId === undefined ? '' : `/${fileId}`}`;
  return query.size ? `${path}?${query}` : path;
}

export const MODEL_ENDINGS = ['.stl', '.obj', '.3mf'];
export const isModelFile = (name: string) => MODEL_ENDINGS.some((ending) => name.toLowerCase().endsWith(ending));
