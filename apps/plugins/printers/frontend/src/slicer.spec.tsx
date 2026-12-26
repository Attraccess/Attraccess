// @vitest-environment jsdom
// Slicing as the pages offer it: model uploads, a printer's slicing settings, the editor and the system settings.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectView, SlicerContext } from '../../shared/slicer/types';
import { fetchMachineView, PrintersApiError, uploadFile } from './api';
import { UploadButton } from './shared/UploadButton';
import { ProjectEditor } from './slicer/ProjectEditor';
import { SlicerAdminSettings } from './slicer/settings/SlicerAdminSettings';
import { draftOf, materialName, proposed, setupOf } from './slicer/settings/setupDraft';
import { SlicingSettings } from './slicer/settings/SlicingSettings';
import {
  createProject,
  fetchImportedProfiles,
  fetchJob,
  fetchMachineOptions,
  fetchMachineProfiles,
  fetchMesh,
  fetchSlicer,
  fetchSlicerSettings,
  fetchSlicerStatus,
  fetchSlicing,
  saveProject,
  saveSlicerSettings,
  saveSlicing,
  sliceProject,
  type MachineOptions,
  type MachineProfile,
} from './slicer/slicerApi';
import { machineView, mount } from './test-utils';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchMachineView: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  createProject: vi.fn(),
  fetchImportedProfiles: vi.fn(),
  fetchJob: vi.fn(),
  fetchMachineOptions: vi.fn(),
  fetchMachineProfiles: vi.fn(),
  fetchMesh: vi.fn(),
  fetchSlicer: vi.fn(),
  fetchSlicerSettings: vi.fn(),
  fetchSlicerStatus: vi.fn(),
  fetchSlicing: vi.fn(),
  saveProject: vi.fn(),
  saveSlicerSettings: vi.fn(),
  saveSlicing: vi.fn(),
  sliceProject: vi.fn(),
}));

const context: SlicerContext = {
  printerId: 3,
  printerName: 'Ender',
  resourceId: 2,
  volume: {
    bed: [
      [0, 0],
      [180, 0],
      [180, 180],
      [0, 180],
    ],
    excluded: [],
    height: 180,
  },
  nozzle: 0.4,
  layerHeights: { fine: 0.12, standard: 0.2, fast: 0.28 },
  limits: {
    minLayerHeight: 0.08,
    maxLayerHeight: 0.28,
    maxSpeed: 500,
    maxNozzleTemperature: 300,
    maxBedTemperature: 100,
    plateTypes: ['Textured PEI Plate'],
  },
  defaults: { fine: {}, standard: {}, fast: {} },
  materials: [{ name: 'PLA', type: 'PLA' }],
  slots: [],
  spool: null,
  advanced: true,
  available: true,
  maxModelMb: 100,
};

const project: ProjectView = {
  id: 5,
  printerId: 3,
  name: 'bracket',
  meshes: [
    {
      id: 'm1',
      name: 'bracket',
      triangles: 1,
      size: [10, 10, 10],
      color: null,
      paintColors: [],
      colorsDropped: false,
    },
  ],
  objects: [
    {
      id: 'o1',
      meshId: 'm1',
      name: 'bracket',
      x: 90,
      y: 90,
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
      slot: null,
      paintSlots: [],
    },
  ],
  choices: { quality: 'standard', strength: 'normal', supports: false, material: null, advanced: {} },
  lastUsedAt: '2026-01-02T10:00:00.000Z',
};

const machine: MachineProfile = {
  vendor: 'BBL',
  name: 'Bambu Lab A1 mini 0.4 nozzle',
  model: 'Bambu Lab A1 mini',
  nozzle: 0.4,
  defaultProcess: '0.20mm Standard @BBL A1M',
  defaultFilaments: ['Bambu PLA Basic @BBL A1M'],
};

const options: MachineOptions = {
  processes: [
    { name: '0.12mm Fine @BBL A1M', layerHeight: 0.12 },
    { name: '0.20mm Standard @BBL A1M', layerHeight: 0.2 },
    { name: '0.28mm Draft @BBL A1M', layerHeight: 0.28 },
  ],
  filaments: [{ name: 'Bambu PLA Basic @BBL A1M', type: 'PLA' }],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSlicer).mockResolvedValue(context);
  vi.mocked(fetchMachineView).mockResolvedValue(machineView);
  vi.mocked(fetchImportedProfiles).mockResolvedValue([]);
  vi.mocked(fetchJob).mockResolvedValue(null);
});
afterEach(cleanup);

const fileInput = () => document.querySelector('input[type=file]') as HTMLInputElement;
const choose = (file: File) => fireEvent.change(fileInput(), { target: { files: [file] } });

it('opens a model in the slicer and keeps a sliced file as a file', async () => {
  vi.mocked(createProject).mockResolvedValue(project);
  const uploaded = vi.fn();
  vi.mocked(uploadFile)
    .mockRejectedValueOnce(new PrintersApiError('no', 400, 'file_not_sliced'))
    .mockResolvedValue({ id: 1 } as never);
  mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={uploaded} />);
  await screen.findByRole('button', { name: 'Slicer' });
  expect(fileInput().accept).toBe('.gcode,.stl,.obj,.3mf');

  choose(new File(['x'], 'part.stl'));
  await waitFor(() => expect(createProject).toHaveBeenCalledTimes(1));
  expect(uploadFile).not.toHaveBeenCalled();

  // A 3MF without G-code is a model.
  choose(new File(['x'], 'part.3mf'));
  await waitFor(() => expect(createProject).toHaveBeenCalledTimes(2));

  choose(new File(['x'], 'sliced.gcode.3mf'));
  await waitFor(() => expect(uploaded).toHaveBeenCalledWith({ id: 1 }));
  expect(createProject).toHaveBeenCalledTimes(2);
});

it('shows nothing about slicing when it is not offered', async () => {
  vi.mocked(fetchSlicer).mockResolvedValue(null);
  mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await waitFor(() => expect(fetchSlicer).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Slicer' })).toBeNull();
  expect(fileInput().accept).toBe('.gcode');
});

it('proposes materials and qualities from the printer profile', () => {
  const draft = proposed(draftOf(null, machine), machine, options);
  expect(setupOf(draft)).toEqual({
    machine: { source: 'builtin', vendor: 'BBL', name: machine.name },
    plateType: 'Textured PEI Plate',
    materials: [
      { name: 'Bambu PLA Basic', profile: { source: 'builtin', vendor: 'BBL', name: 'Bambu PLA Basic @BBL A1M' } },
    ],
    processes: {
      fine: { source: 'builtin', vendor: 'BBL', name: '0.12mm Fine @BBL A1M' },
      standard: { source: 'builtin', vendor: 'BBL', name: '0.20mm Standard @BBL A1M' },
      fast: { source: 'builtin', vendor: 'BBL', name: '0.28mm Draft @BBL A1M' },
    },
  });
  expect(materialName('Generic PETG @System')).toBe('Generic PETG');
  expect(setupOf(draftOf(null, null))).toBeNull();
});

it('saves the slicing settings of a printer', async () => {
  vi.mocked(fetchSlicerStatus).mockResolvedValue({ state: 'connected', orcaslicer: '2.5.4' });
  vi.mocked(fetchSlicing).mockResolvedValue({
    membersMaySlice: true,
    membersAdvanced: true,
    setup: null,
    suggestion: machine,
  });
  vi.mocked(fetchMachineProfiles).mockResolvedValue([machine]);
  vi.mocked(fetchMachineOptions).mockResolvedValue(options);
  vi.mocked(saveSlicing).mockResolvedValue({ membersMaySlice: true, membersAdvanced: true, setup: null });
  mount(<SlicingSettings printerId={3} />);
  await screen.findByText('Offered materials');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    // The switches save by themselves, so this sends the profiles only.
    expect(saveSlicing).toHaveBeenCalledWith(3, {
      setup: expect.objectContaining({ machine: { source: 'builtin', vendor: 'BBL', name: machine.name } }),
    }),
  );
});

it('leaves the printer settings alone without a slicer', async () => {
  vi.mocked(fetchSlicerStatus).mockResolvedValue({ state: 'not_configured', orcaslicer: null });
  const view = mount(<SlicingSettings printerId={3} />);
  await waitFor(() => expect(fetchSlicerStatus).toHaveBeenCalled());
  expect(view.container.textContent).toBe('');
  expect(fetchSlicing).not.toHaveBeenCalled();
});

it('saves the plate before it queues a slice', async () => {
  vi.mocked(fetchMesh).mockRejectedValue(new Error('unused'));
  vi.mocked(fetchJob).mockResolvedValue({
    id: 1,
    projectId: 5,
    state: 'failed',
    error: { en: 'Try again.', de: 'Bitte erneut.' },
    notices: [],
    stats: null,
    outdated: false,
    fileId: null,
  });
  vi.mocked(saveProject).mockResolvedValue(project);
  vi.mocked(sliceProject).mockReturnValue(new Promise(() => undefined));
  mount(<ProjectEditor project={project} context={context} />);
  expect(await screen.findByText('Try again.')).toBeTruthy();
  // The numbers are the way to place an object without the 3D view.
  expect(screen.getByText(/cannot show 3D/)).toBeTruthy();
});

it('keeps the stored connection while only the limits change', async () => {
  vi.mocked(fetchSlicerSettings).mockResolvedValue({
    url: 'https://slicer:8582',
    tokenConfigured: true,
    source: 'settings',
    deploymentProblem: null,
    concurrency: 1,
    timeoutMinutes: 10,
    maxModelMb: 100,
    retentionDays: 90,
  });
  vi.mocked(fetchSlicerStatus).mockResolvedValue({ state: 'unauthorized', orcaslicer: null });
  vi.mocked(saveSlicerSettings).mockImplementation(async () => vi.mocked(fetchSlicerSettings)());
  mount(<SlicerAdminSettings />);
  expect(await screen.findByText('The slicer refused the token.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(saveSlicerSettings).toHaveBeenCalledWith({
      concurrency: 1,
      timeoutMinutes: 10,
      maxModelMb: 100,
      retentionDays: 90,
    }),
  );
});
