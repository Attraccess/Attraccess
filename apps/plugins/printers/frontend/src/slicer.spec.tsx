// @vitest-environment jsdom
// Slicing as the pages offer it: model uploads, a printer's slicing settings, the editor and the system settings.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchMachineView, PrintersApiError, uploadFile } from './api';
import { UploadButton } from './shared/UploadButton';
import { ProjectEditor } from './slicer/ProjectEditor';
import { SlicerAdminSettings } from './slicer/settings/SlicerAdminSettings';
import { draftOf, materialName, proposed, setupOf } from './slicer/settings/setupDraft';
import { SlicingSettings } from './slicer/settings/SlicingSettings';
import {
  createFile,
  fetchImportedProfiles,
  fetchJob,
  fetchMachineOptions,
  fetchMachineProfiles,
  fetchMesh,
  fetchSlicer,
  fetchSlicerSettings,
  fetchSlicerStatus,
  fetchSlicing,
  saveFile,
  saveSlicerSettings,
  saveSlicing,
  sliceFile,
  type MachineOptions,
  type MachineProfile,
} from './slicer/slicerApi';
import { doneJob, meshBytes, slicerContext as context, slicerProject as project } from './slicer.test-utils';
import { machineView, mount } from './test-utils';

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchMachineView: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  createFile: vi.fn(),
  fetchImportedProfiles: vi.fn(),
  fetchJob: vi.fn(),
  fetchMachineOptions: vi.fn(),
  fetchMachineProfiles: vi.fn(),
  fetchMesh: vi.fn(),
  fetchSlicer: vi.fn(),
  fetchSlicerSettings: vi.fn(),
  fetchSlicerStatus: vi.fn(),
  fetchSlicing: vi.fn(),
  saveFile: vi.fn(),
  saveSlicerSettings: vi.fn(),
  saveSlicing: vi.fn(),
  sliceFile: vi.fn(),
}));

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

it('opens a model in the slicer without storing it as a file', async () => {
  vi.mocked(createFile).mockResolvedValue({ id: 5 });
  const { router } = mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await waitFor(() => expect(fileInput().accept).toBe('.gcode,.stl,.obj,.3mf'));

  // Also a `.3mf`: with "My files" full it would never get to the slicer.
  for (const [index, name] of ['part.stl', 'part.3mf'].entries()) {
    choose(new File(['x'], name));
    await waitFor(() => expect(createFile).toHaveBeenCalledTimes(index + 1));
    await waitFor(() => expect(router.state.location.pathname).toBe('/printer-slicer/5'));
    expect(router.state.location.search).toBe('?printer=3');
  }
  expect(uploadFile).not.toHaveBeenCalled();
});

it('keeps a sliced file as a file, whatever its name says', async () => {
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('Sliced already.', 400, 'model_sliced'));
  vi.mocked(uploadFile).mockResolvedValue({ id: 1 } as never);
  const uploaded = vi.fn();
  mount(<UploadButton printerId={3} accept={['.3mf']} onUploaded={uploaded} />);
  await waitFor(() => expect(fileInput().accept).toContain('.stl'));
  choose(new File(['x'], 'sliced.gcode.3mf'));
  await waitFor(() => expect(uploaded).toHaveBeenCalledTimes(1));
  expect(createFile).not.toHaveBeenCalled();

  choose(new File(['x'], 'sliced.3mf'));
  await waitFor(() => expect(uploaded).toHaveBeenCalledTimes(2));
  expect(createFile).toHaveBeenCalledTimes(1);
});

it.each(['model_sliced_unprintable', 'too_many_files'])('says %s and uploads nothing else', async (code) => {
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('The reason.', 400, code));
  mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await waitFor(() => expect(fileInput().accept).toContain('.stl'));
  choose(new File(['x'], 'part.3mf'));
  expect(await screen.findByText('The reason.')).toBeTruthy();
  expect(uploadFile).not.toHaveBeenCalled();
});

it.each(['too_many_files', 'model_too_large'])('keeps a sliced .3mf that models may not be (%s)', async (code) => {
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('The reason.', 400, code));
  vi.mocked(uploadFile).mockResolvedValue({ id: 1 } as never);
  const uploaded = vi.fn();
  mount(<UploadButton printerId={3} accept={['.gcode', '.3mf']} onUploaded={uploaded} />);
  await waitFor(() => expect(fileInput().accept).toContain('.stl'));
  choose(new File(['x'], 'plate.3mf'));
  await waitFor(() => expect(uploaded).toHaveBeenCalledWith({ id: 1 }));

  // It was a model after all: why it cannot be sliced counts.
  vi.mocked(uploadFile).mockRejectedValue(new PrintersApiError('Not sliced.', 400, 'file_not_sliced'));
  choose(new File(['x'], 'model.3mf'));
  expect(await screen.findByText('The reason.')).toBeTruthy();
});

it('shows nothing about slicing when it is not offered', async () => {
  vi.mocked(fetchSlicer).mockResolvedValue(null);
  mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await waitFor(() => expect(fetchSlicer).toHaveBeenCalled());
  expect(fileInput().accept).toBe('.gcode');
});

it('offers no model upload while a profile of the printer is removed', async () => {
  vi.mocked(fetchSlicer).mockResolvedValue({ ...context, profileMissing: true });
  const { client } = mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await waitFor(() => expect(client.getQueryData(['printers', 'slicer', 3])).toBeTruthy());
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
  vi.mocked(fetchMesh).mockResolvedValue(meshBytes(20, 20));
  let saved: () => void = () => undefined;
  vi.mocked(saveFile).mockReturnValue(new Promise((resolve) => (saved = () => resolve(project))));
  vi.mocked(sliceFile).mockReturnValue(new Promise(() => undefined));
  mount(<ProjectEditor project={project} context={context} isOwn isNewHere={false} onPrinter={vi.fn()} />);
  // The numbers are the way to place an object without the 3D view.
  expect(screen.getByText(/cannot show 3D/)).toBeTruthy();
  const x = await screen.findByRole('textbox', { name: 'Position X (mm)' });
  fireEvent.change(x, { target: { value: '55.5' } });
  fireEvent.blur(x);
  fireEvent.click(screen.getByRole('button', { name: /^Slice for/ }));
  await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
  expect(vi.mocked(saveFile).mock.calls[0][2].objects?.[0].x).toBe(55.5);
  expect(sliceFile).not.toHaveBeenCalled();
  saved();
  await waitFor(() => expect(sliceFile).toHaveBeenCalledWith(5, 3, 'r1', null));
});

it('says why the last slice failed', async () => {
  vi.mocked(fetchMesh).mockResolvedValue(meshBytes(20, 20));
  vi.mocked(fetchJob).mockResolvedValue({
    ...doneJob,
    state: 'failed',
    error: { en: 'Try again.', de: 'Bitte erneut.' },
    stats: null,
  });
  mount(<ProjectEditor project={project} context={context} isOwn isNewHere={false} onPrinter={vi.fn()} />);
  expect(await screen.findByText('Try again.')).toBeTruthy();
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
