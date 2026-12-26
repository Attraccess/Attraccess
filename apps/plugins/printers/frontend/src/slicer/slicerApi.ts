// The slicer routes of the plugin's backend.
import type {
  JobView,
  PlateObject,
  ProfileRef,
  ProjectView,
  SliceChoices,
  SlicerContext,
  SlicingSetup,
} from '../../../shared/slicer/types';
import { client, json, refusalOf, request } from '../api';

export interface ProjectSummary {
  id: number;
  name: string;
  userId: number;
  /** Who made it; only told to managers. */
  owner?: string | null;
  lastUsedAt: string;
}

export const fetchSlicer = (printerId: number) => request<SlicerContext | null>(`/${printerId}/slicer`);
export const fetchProjects = (printerId: number) => request<ProjectSummary[]>(`/${printerId}/projects`);

const upload = (path: string, file: File) =>
  request<ProjectView>(`${path}?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  });

export const createProject = (printerId: number, file: File) => upload(`/${printerId}/projects`, file);

const projectPath = (printerId: number, projectId: number) => `/${printerId}/projects/${projectId}`;

export const fetchProject = (printerId: number, projectId: number) =>
  request<ProjectView>(projectPath(printerId, projectId));
export const addModel = (printerId: number, projectId: number, file: File) =>
  upload(`${projectPath(printerId, projectId)}/models`, file);
export const saveProject = (
  printerId: number,
  projectId: number,
  patch: { name?: string; objects?: PlateObject[]; choices?: SliceChoices },
  init: RequestInit = {},
) => request<ProjectView>(projectPath(printerId, projectId), { ...json('PATCH', patch), ...init });
export const deleteProject = (printerId: number, projectId: number) =>
  request<null>(projectPath(printerId, projectId), { method: 'DELETE' });

/** Refused when the project is no longer the one of `revision`. */
export const sliceProject = (printerId: number, projectId: number, revision: string) =>
  request<JobView>(`${projectPath(printerId, projectId)}/slice`, json('POST', { revision }));
export const fetchJob = (printerId: number, projectId: number) =>
  request<JobView | null>(`${projectPath(printerId, projectId)}/job`);
export const cancelJob = (printerId: number, projectId: number, jobId: number) =>
  request<null>(`${projectPath(printerId, projectId)}/jobs/${jobId}`, { method: 'DELETE' });
export const saveResult = (printerId: number, projectId: number, jobId: number, picture: Blob | null) =>
  request<{ fileId: number }>(`${projectPath(printerId, projectId)}/jobs/${jobId}/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: picture,
  });

async function binary(path: string): Promise<ArrayBuffer> {
  const response = await client.fetch(path);
  if (!response.ok) throw await refusalOf(response);
  return response.arrayBuffer();
}

export const fetchMesh = (printerId: number, projectId: number, meshId: string) =>
  binary(`${projectPath(printerId, projectId)}/meshes/${meshId}`);
export const fetchToolpath = (printerId: number, projectId: number, jobId: number, low: boolean) =>
  binary(`${projectPath(printerId, projectId)}/jobs/${jobId}/toolpath${low ? '?detail=low' : ''}`);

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

export interface MachineOptions {
  processes: { name: string; layerHeight: number | null }[];
  filaments: { name: string; type: string | null }[];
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
export const fetchMachineOptions = (vendor: string, machine: string) =>
  request<MachineOptions>(`/slicer/options?${new URLSearchParams({ vendor, machine })}`);
export const fetchImportedProfiles = () => request<ImportedProfile[]>('/slicer/profiles');
export const importProfile = (content: string) =>
  request<ImportedProfile>('/slicer/profiles', json('POST', { content }));
export const deleteProfile = (id: number) => request<null>(`/slicer/profiles/${id}`, { method: 'DELETE' });
export const fetchSlicing = (printerId: number) => request<SlicingView>(`/${printerId}/slicing`);
export const saveSlicing = (printerId: number, patch: Partial<Omit<SlicingView, 'suggestion'>>) =>
  request<SlicingView>(`/${printerId}/slicing`, json('PUT', patch));

/** Where the slicer pages live. */
export const slicerPath = (printerId: number, projectId?: number) =>
  `/printer-slicer/${printerId}${projectId === undefined ? '' : `/${projectId}`}`;

export const MODEL_ENDINGS = ['.stl', '.obj', '.3mf'];
export const isModelFile = (name: string) => MODEL_ENDINGS.some((ending) => name.toLowerCase().endsWith(ending));
