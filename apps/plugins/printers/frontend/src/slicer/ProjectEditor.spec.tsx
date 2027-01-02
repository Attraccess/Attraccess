// @vitest-environment jsdom
// What a person changes in the editor stays, whatever arrives from the server meanwhile, and what it says is true.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeshInfo, PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { fetchFiles, fetchMachineView, PrintersApiError, startPrint } from '../api';
import {
  doneJob,
  meshBytes,
  nozzleProfiles,
  plateObject,
  slicerContext,
  offeredFilament,
  pickTool,
  slicerProject,
  toolField,
  turnPart,
  stubLayout,
} from '../slicer.test-utils';
import { machineView, mount, printerFile } from '../test-utils';
import { ProjectEditor } from './ProjectEditor';
import {
  addModel,
  cancelJob,
  fetchJob,
  fetchMesh,
  fetchProfiles,
  fetchFileOn,
  fetchStandings,
  saveFile,
  sliceFile,
} from './slicerApi';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  fetchFiles: vi.fn(),
  fetchMachineView: vi.fn(),
  startPrint: vi.fn(),
}));
vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  addModel: vi.fn(),
  cancelJob: vi.fn(),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  fetchProfiles: vi.fn(),
  fetchFileOn: vi.fn(),
  fetchStandings: vi.fn(),
  saveFile: vi.fn(),
  sliceFile: vi.fn(),
}));

const waiting = { ...doneJob, state: 'waiting' as const, stats: null };
const second: PlateObject = { ...plateObject, id: 'o2', name: 'cover', x: 120, y: 120 };
const mesh = (patch: Partial<MeshInfo>): MeshInfo => ({ ...slicerProject.meshes[0], ...patch });

beforeEach(() => {
  vi.resetAllMocks();
  stubLayout();
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(fetchProfiles).mockResolvedValue(nozzleProfiles);
  vi.mocked(fetchFiles).mockResolvedValue([{ ...printerFile, id: 9 }]);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => ({ ...slicerProject, ...patch }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const editor = (patch: Partial<ProjectView> = {}, allowed: Partial<SlicerContext> = {}) =>
  mount(
    <ProjectEditor
      project={{ ...slicerProject, ...patch }}
      context={{ ...slicerContext, ...allowed }}
      isOwn
      isNewHere={false}
      backTo="/printer-slicer"
      onPrinter={vi.fn()}
    />,
  );
const field = toolField;
const enter = async (name: string, value: string) => {
  const input = await field(name);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const stored = () => vi.mocked(saveFile).mock.lastCall?.[2].objects ?? [];
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** What the server stamps on a file that took in the upload under way. */
const uploadWrites = () => ({ common: vi.mocked(addModel).mock.lastCall?.[3].write ?? null, printer: null });

it('keeps what was changed while a model was uploaded and adds only the new model', async () => {
  let arrive: (view: ProjectView) => void = () => undefined;
  vi.mocked(addModel).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  editor({ objects: [plateObject, second] });
  await field('Position X (mm)');
  fireEvent.change(document.querySelector('[data-cy=printers-model-input]') as HTMLInputElement, {
    target: { files: [new File(['x'], 'lid.stl')] },
  });
  // The file first, then the printer: both are numbers, so only this tells a swap.
  await waitFor(() =>
    expect(addModel).toHaveBeenCalledWith(slicerProject.id, slicerProject.printerId, expect.any(File), {
      write: expect.any(String),
      seen: null,
      keep: [],
    }),
  );
  await enter('Position X (mm)', '70');

  // The server answers with the plate as it was stored when the upload arrived.
  const lid = { ...plateObject, id: 'o3', meshId: 'm2', name: 'lid', x: 150 };
  await act(async () =>
    arrive({
      ...slicerProject,
      writes: uploadWrites(),
      meshes: [mesh({}), mesh({ id: 'm2', name: 'lid' })],
      objects: [plateObject, second, lid],
    }),
  );
  expect(await screen.findByRole('option', { name: /lid$/ })).toBeTruthy();
  await waitFor(() => expect(stored()).toHaveLength(3));
  expect(stored().map(({ name, x }) => [name, x])).toEqual([
    ['bracket', 70],
    ['cover', 120],
    ['lid', 150],
  ]);
  await waitFor(() => expect(fetchMesh).toHaveBeenCalledWith(5, 'm2'));
});

it('shows the result of a slice that took over an edit made while it waited', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(sliceFile).mockResolvedValue(waiting);
  editor();
  await field('Position X (mm)');
  vi.mocked(fetchJob).mockResolvedValue(waiting);
  fireEvent.click(button('Slice'));
  await screen.findByText('Waiting to be sliced');
  vi.mocked(saveFile).mockResolvedValue({ ...slicerProject, revision: 'r2' });
  await enter('Position X (mm)', '70');
  await pass(800);
  expect(saveFile).toHaveBeenCalled();

  vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, revision: 'r2' });
  await pass(1_600);
  expect(await screen.findByText(/ready for/)).toBeTruthy();
});

it('shows no result while the plate has a change the slicer cannot know', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(sliceFile).mockResolvedValue(waiting);
  editor();
  await field('Position X (mm)');
  fireEvent.click(button('Slice'));
  await screen.findByText('Waiting to be sliced');
  let answer: () => void = () => undefined;
  vi.mocked(saveFile).mockReturnValue(
    new Promise((resolve) => (answer = () => resolve({ ...slicerProject, revision: 'r2' }))),
  );
  await enter('Position X (mm)', '70');
  vi.mocked(fetchJob).mockResolvedValue(doneJob);
  await pass(1_600);
  await screen.findByRole('radio', { name: 'Preview' });
  expect(screen.queryByText(/ready for/)).toBeNull();

  // Saved, the server is asked whether the slice still is one of this plate.
  vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, outdated: true, revision: 'r2' });
  const asked = vi.mocked(fetchJob).mock.calls.length;
  await act(async () => answer());
  await waitFor(() => expect(vi.mocked(fetchJob).mock.calls.length).toBeGreaterThan(asked));
  expect(screen.queryByText(/ready for/)).toBeNull();
});

it('says that an empty plate needs a model, and takes one there', async () => {
  editor({ objects: [], meshes: [] });
  const note = (await screen.findByText(/The plate is empty/)).closest('[data-cy=printers-slicer-notes]');
  expect(within(note as HTMLElement).getByRole('button', { name: /Add/ })).toBeTruthy();
});

it('loads a model again that could not be loaded', async () => {
  vi.mocked(fetchMesh).mockRejectedValue(new PrintersApiError('The model is not there.', 404));
  editor();
  const again = await screen.findByRole('button', { name: 'Try again' });
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  fireEvent.click(again);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull());
  expect(screen.queryByText('The model is not there.')).toBeNull();
});

it('loads and judges only the models that are on the plate', async () => {
  const colored = mesh({ id: 'm2', paintColors: ['#ff0000'], colorsDropped: true });
  editor({ meshes: [mesh({}), colored] });
  await field('Position X (mm)');
  expect(vi.mocked(fetchMesh).mock.calls.map(([, id]) => id)).toEqual(['m1']);
  expect(screen.queryByText(/one colour|could not be taken over/)).toBeNull();
});

it.each([
  [false, /one material at a time/],
  [true, /names no loaded materials/],
])('says why a coloured model prints in one colour (nothing loaded: %s)', async (noMaterials, text) => {
  editor({ meshes: [mesh({ paintColors: ['#ff0000'] })] }, { noMaterials });
  expect(await screen.findByText(text)).toBeTruthy();
});

it('shows the material that is sliced when none was chosen: the loaded one', async () => {
  vi.mocked(fetchProfiles).mockResolvedValue({
    ...nozzleProfiles,
    filaments: [offeredFilament('PLA', 'PLA'), offeredFilament('Generic PETG', 'PETG')],
  });
  const spool = { slot: 254, name: 'Spool', type: 'PETG', color: null };
  editor({}, { spool });
  expect(await screen.findByRole('button', { name: /^Generic PETG/ })).toBeTruthy();
});

it('marks a slot nobody can slice for and slices nothing from it', async () => {
  const slots = [
    { slot: 0, name: 'Slot 1', type: 'PLA', color: '#ffffff' },
    { slot: 1, name: 'Slot 2', type: 'PA-CF', color: '#000000' },
  ];
  editor({ objects: [{ ...plateObject, slot: 1 }] }, { slots });
  await field('Position X (mm)');
  expect(screen.getByRole('button', { name: /Object$/ }).textContent).toContain('PA-CF · not offered for slicing');
  expect(screen.getByRole('alert').textContent).toMatch(/Slot 2 holds PA-CF, which is not offered/);
  expect(button('Slice').disabled).toBe(true);
});

it('gives a typed number to the object it was typed for', async () => {
  editor({ objects: [plateObject, second] });
  fireEvent.change(await field('Position X (mm)'), { target: { value: '-12.5' } });
  // On a touch screen the other object is selected before the field loses the focus.
  fireEvent.click(screen.getByRole('option', { name: /cover$/ }));
  fireEvent.blur(await field('Position X (mm)'));
  await waitFor(() => expect(stored().map(({ x }) => x)).toEqual([-12.5, 120]));
  expect((await field('Position X (mm)')).value).toBe('120');
});

it('keeps a change made between typing a number and leaving its field', async () => {
  editor();
  fireEvent.change(await field('Turn Z (°)'), { target: { value: '45' } });
  await turnPart();
  fireEvent.blur(await field('Turn Z (°)'));
  await waitFor(() => expect(stored()).toHaveLength(1));
  await waitFor(() => expect(stored()[0].rotation[2]).toBeCloseTo(Math.sin((67.5 * Math.PI) / 180)));
});

it('turns around every axis by a typed angle', async () => {
  editor();
  await enter('Turn X (°)', '-180');
  await waitFor(() => expect(stored()[0]?.rotation[0]).toBeCloseTo(-1));
  await enter('Turn Y (°)', '180');
  await waitFor(() => expect(stored()[0].rotation.map((value) => Math.round(Math.abs(value)))).toEqual([0, 0, 1, 0]));
});

it('makes no more copies than a plate may hold, and says so', async () => {
  const objects = Array.from({ length: 64 }, (_, index) => ({
    ...plateObject,
    id: `o${index}`,
    name: `part ${index}`,
  }));
  editor({ objects });
  await field('Position X (mm)');
  fireEvent.click(button('Copy'));
  expect(screen.getByText(/at most 64 objects/)).toBeTruthy();
  expect(saveFile).not.toHaveBeenCalled();
});

it('asks before an object is deleted and leaves the focus at the list', async () => {
  editor({ objects: [plateObject, second] });
  await field('Position X (mm)');
  fireEvent.click(button('Delete'));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toContain('“bracket” is removed');
  expect(screen.getAllByText('bracket').length).toBeGreaterThan(0);
  fireEvent.click([...dialog.querySelectorAll('button')].find((item) => item.textContent === 'Delete') as HTMLElement);
  await waitFor(() => expect(screen.queryByRole('option', { name: /bracket$/ })).toBeNull());
  await waitFor(() => expect(document.activeElement?.closest('[role=listbox]')).toBeTruthy());
});

it('moves the focus from a button that goes away to the one in its place', async () => {
  vi.mocked(sliceFile).mockResolvedValue(waiting);
  vi.mocked(cancelJob).mockResolvedValue(null);
  editor();
  await field('Position X (mm)');
  vi.mocked(fetchJob).mockResolvedValue(waiting);
  act(() => button('Slice').focus());
  fireEvent.click(button('Slice'));
  const cancel = await screen.findByRole('button', { name: 'Cancel' });
  await waitFor(() => expect(document.activeElement).toBe(cancel));

  vi.mocked(fetchJob).mockResolvedValue({ ...waiting, state: 'cancelled' });
  fireEvent.click(cancel);
  await waitFor(() => expect(document.activeElement).toBe(screen.queryByRole('button', { name: 'Slice' })));
});

it('leaves the focus where the person put it when a slice ends', async () => {
  vi.mocked(fetchJob).mockResolvedValue(waiting);
  editor();
  const x = await field('Position X (mm)');
  await screen.findByRole('button', { name: 'Cancel' });
  act(() => x.focus());
  vi.mocked(fetchJob).mockResolvedValue({ ...waiting, state: 'cancelled' });
  await screen.findByRole('button', { name: 'Slice' });
  expect(document.activeElement).toBe(x);
});

it('asks before the page is left with a change that could not be saved', async () => {
  vi.mocked(saveFile).mockRejectedValue(new PrintersApiError('Not valid.', 400, 'invalid_project'));
  const { router } = editor();
  await enter('Position X (mm)', '70');
  await screen.findByText('Your last change is not saved.');
  const leave = () => act(() => router.navigate('/elsewhere'));
  await leave();
  fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(router.state.location.pathname).toBe('/');
  await leave();
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/elsewhere'));
});

describe('a project that is changed elsewhere too', () => {
  const elsewhere: ProjectView = { ...slicerProject, objects: [{ ...plateObject, x: 90 }], revision: 'r2' };
  const changed = () => screen.queryByText('Changed elsewhere');
  const focusWindow = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')));

  it('shows no result of a plate that is not the one shown, until it is loaded again', async () => {
    vi.mocked(fetchJob).mockResolvedValue(doneJob);
    editor();
    await screen.findByText(/ready for/);

    vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, id: 2, revision: 'r2' });
    vi.mocked(fetchFileOn).mockResolvedValue(elsewhere);
    await focusWindow();
    await waitFor(() => expect(changed()).toBeTruthy());
    expect(screen.queryByText(/ready for/)).toBeNull();
    expect((await field('Position X (mm)')).value).toBe('40');

    act(() => button('Load again').focus());
    fireEvent.click(button('Load again'));
    await waitFor(async () => expect((await field('Position X (mm)')).value).toBe('90'));
    expect(changed()).toBeNull();
    expect(await screen.findByText(/ready for/)).toBeTruthy();
    expect(saveFile).not.toHaveBeenCalled();

    // The pressed button is gone.
    await waitFor(() => expect(document.activeElement).toBe(button('Print')));
  });

  it('slices only what is shown, and offers the slice before no more', async () => {
    const failed = { ...doneJob, id: 2, state: 'failed' as const, stats: null, fileId: null };
    vi.mocked(fetchJob).mockResolvedValue({ ...failed, previous: doneJob });
    vi.mocked(sliceFile).mockRejectedValue(new PrintersApiError('Changed.', 409, 'project_changed'));
    editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Slice again' }));
    await waitFor(() => expect(changed()).toBeTruthy());
    expect(screen.queryByText(/ready for/)).toBeNull();
    expect(sliceFile).toHaveBeenCalledWith(5, 3, 'r1', null);

    // Going on here is a decision for this version.
    vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => ({
      ...slicerProject,
      ...patch,
      revision: 'r3',
    }));
    vi.mocked(sliceFile).mockResolvedValue({ ...waiting, revision: 'r3' });
    await enter('Position X (mm)', '70');
    expect(changed()).toBeNull();
    fireEvent.click(button('Slice again'));
    await waitFor(() => expect(sliceFile).toHaveBeenLastCalledWith(5, 3, 'r3', null));
    expect(changed()).toBeNull();
  });

  /** Saves as the server does: every change makes another revision. */
  const savesAs = (revision: string) =>
    vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => ({
      ...slicerProject,
      ...patch,
      revision,
    }));
  const seenElsewhere = async () => {
    vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, revision: 'r2' });
    editor();
    await waitFor(() => expect(changed()).toBeTruthy());
  };

  it('is this version again once the person goes on with it', async () => {
    await seenElsewhere();
    savesAs('r3');
    vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, revision: 'r3', outdated: true });
    await enter('Position X (mm)', '70');
    await waitFor(() => expect(saveFile).toHaveBeenCalled());
    await act(async () => undefined);
    await waitFor(() => expect(button('Slice again')).toBeTruthy());
    expect(changed()).toBeNull();
  });

  it('is not taken for changed because of a slice known from before it was opened', async () => {
    vi.mocked(fetchJob).mockResolvedValue(doneJob);
    const { client } = editor();
    await screen.findByText(/ready for/);
    cleanup();
    vi.mocked(fetchJob).mockReturnValue(new Promise(() => undefined));
    mount(
      <ProjectEditor
        project={elsewhere}
        context={slicerContext}
        isOwn
        isNewHere={false}
        backTo="/printer-slicer"
        onPrinter={vi.fn()}
      />,
      '/',
      client,
    );
    expect((await field('Position X (mm)')).value).toBe('90');
    expect(changed()).toBeNull();
  });

  it('can be loaded again when this version cannot be saved any more', async () => {
    await seenElsewhere();
    vi.mocked(saveFile).mockRejectedValue(new PrintersApiError('Not valid.', 400, 'invalid_project'));
    await enter('Position X (mm)', '70');
    expect(await screen.findByText(/can no longer be saved/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save again' })).toBeNull();
    vi.mocked(fetchFileOn).mockResolvedValue(elsewhere);
    fireEvent.click(button('Load again'));
    await waitFor(async () => expect((await field('Position X (mm)')).value).toBe('90'));
    expect(screen.queryByText(/can no longer be saved/)).toBeNull();
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
  });

  it('is loaded over a change made meanwhile, which is not sent', async () => {
    await seenElsewhere();
    let answer: () => void = () => undefined;
    vi.mocked(fetchFileOn).mockReturnValue(new Promise((resolve) => (answer = () => resolve(elsewhere))));
    fireEvent.click(button('Load again'));
    await enter('Position X (mm)', '70');
    await act(async () => answer());
    await waitFor(async () => expect((await field('Position X (mm)')).value).toBe('90'));
    expect(changed()).toBeNull();
    expect(saveFile).not.toHaveBeenCalled();
  });

  it('is not meant when an own change overtakes the request to slice', async () => {
    let refuse: () => void = () => undefined;
    const refused = new PrintersApiError('Changed.', 409, 'project_changed');
    vi.mocked(sliceFile).mockReturnValueOnce(new Promise((_, reject) => (refuse = () => reject(refused))));
    vi.mocked(sliceFile).mockResolvedValue({ ...waiting, revision: 'r3' });
    editor();
    await field('Position X (mm)');
    fireEvent.click(button('Slice'));
    await waitFor(() => expect(sliceFile).toHaveBeenCalledWith(5, 3, 'r1', null));
    savesAs('r3');
    vi.mocked(fetchJob).mockResolvedValue({ ...waiting, revision: 'r3' });
    await enter('Position X (mm)', '70');
    await act(async () => refuse());
    await waitFor(() => expect(sliceFile).toHaveBeenLastCalledWith(5, 3, 'r3', null));
    expect(await screen.findByText('Waiting to be sliced')).toBeTruthy();
    expect(changed()).toBeNull();
  });

  it('is not announced as sliced', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(sliceFile).mockResolvedValue(waiting);
    editor();
    await field('Position X (mm)');
    fireEvent.click(button('Slice'));
    await screen.findByText('Waiting to be sliced');
    vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, revision: 'r2' });
    await pass(1_600);
    await waitFor(() => expect(changed()).toBeTruthy());
    expect(screen.queryByText(/The result is shown/)).toBeNull();
  });

  it('stays when it cannot be loaded again', async () => {
    vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, revision: 'r2' });
    vi.mocked(fetchFileOn).mockRejectedValue(new PrintersApiError('Not now.', 500));
    editor();
    fireEvent.click(await screen.findByRole('button', { name: 'Load again' }));
    expect(await screen.findByText('Not now.')).toBeTruthy();
    expect((await field('Position X (mm)')).value).toBe('40');
  });
});

it('keeps the result of the slice before a failed one, to print or to slice again', async () => {
  const failed = { ...doneJob, id: 2, state: 'failed' as const, stats: null, fileId: null };
  vi.mocked(fetchJob).mockResolvedValue({ ...failed, previous: doneJob });
  editor();
  expect(await screen.findByText(/ready for/)).toBeTruthy();
  expect(button('Slice again')).toBeTruthy();
});

it('does not show one from before a failure that is not of the plate any more', async () => {
  const failed = { ...doneJob, id: 2, state: 'failed' as const, stats: null, fileId: null };
  vi.mocked(fetchJob).mockResolvedValue({ ...failed, previous: { ...doneJob, outdated: true } });
  editor();
  expect(await screen.findByRole('button', { name: 'Slice again' })).toBeTruthy();
  expect(screen.queryByText(/ready for/)).toBeNull();
});

it.each([
  ['printer', /the printer's settings changed since the last slice/],
  ['model', /the model or the settings changed/],
] as const)('says what made the last slice outdated: %s', async (outdatedReason, text) => {
  vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, outdated: true, outdatedReason });
  editor();
  expect(await screen.findByText(text)).toBeTruthy();
});

it.each([
  [true, /Not used with this printer and nozzle: Walls/],
  [false, /Not available to you on this printer: Walls/],
])('says why a setting is left out (may set it: %s)', async (advanced, text) => {
  // Out of the printer's range when the person may set it, merely not theirs to set when not.
  editor({ choices: { ...slicerProject.choices, advanced: { wall_loops: advanced ? 999 : 3 } } }, { advanced });
  expect(await screen.findByText(text)).toBeTruthy();
});

it('does not offer to slice for a printer whose profile is gone, and says why', async () => {
  editor({}, { profileMissing: true });
  expect(await screen.findByText(/slicing profile of this printer is not available/)).toBeTruthy();
  await field('Position X (mm)');
  expect(button('Slice').disabled).toBe(true);
});

it('shows the result although a save before the last one failed', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(sliceFile).mockResolvedValue(waiting);
  let fail: () => void = () => undefined;
  vi.mocked(saveFile).mockReturnValueOnce(new Promise((_, reject) => (fail = () => reject(new Error('gone')))));
  editor();
  await enter('Position X (mm)', '70');
  await pass(800);
  await enter('Position X (mm)', '75');
  vi.mocked(fetchJob).mockResolvedValue(doneJob);
  fireEvent.click(button('Slice'));
  await pass(5_000);
  await act(async () => fail());
  await pass(2_000);
  expect(await screen.findByText(/ready for/)).toBeTruthy();
  expect(saveFile).toHaveBeenCalledTimes(2);
  expect(stored()[0].x).toBe(75);
  expect(screen.queryByText('Your last change is not saved.')).toBeNull();
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true);
});

it('keeps watching a new slice when an answer about the one before arrives late', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const failed = { ...doneJob, state: 'failed' as const, stats: null, fileId: null };
  vi.mocked(fetchJob).mockResolvedValue(failed);
  editor();
  await screen.findByRole('button', { name: 'Slice' });
  let late: () => void = () => undefined;
  vi.mocked(fetchJob).mockReturnValueOnce(new Promise((resolve) => (late = () => resolve(failed))));
  await act(async () => void window.dispatchEvent(new Event('visibilitychange')));
  const next = { ...waiting, id: 2 };
  vi.mocked(sliceFile).mockResolvedValue(next);
  vi.mocked(fetchJob).mockResolvedValue(next);
  fireEvent.click(button('Slice'));
  await screen.findByText('Waiting to be sliced');
  await act(async () => late());
  await pass(100);
  expect(screen.getByText('Waiting to be sliced')).toBeTruthy();
  vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, id: 2 });
  await pass(1_600);
  expect(await screen.findByText(/ready for/)).toBeTruthy();
});

describe('saving', () => {
  const lid = { ...plateObject, id: 'o3', meshId: 'm2', name: 'lid', x: 150 };
  const withLid = {
    ...slicerProject,
    meshes: [mesh({}), mesh({ id: 'm2', name: 'lid' })],
    objects: [plateObject, lid],
  };
  const upload = () =>
    fireEvent.change(document.querySelector('[data-cy=printers-model-input]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'lid.stl')] },
    });
  /** An upload that arrives when the returned function is called. */
  const slowUpload = () => {
    let arrive: (view: ProjectView) => void = () => undefined;
    vi.mocked(addModel).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    return (view: ProjectView) => act(async () => arrive(view));
  };
  /** A save that is answered when the returned function is called. */
  const slowSave = () => {
    let answer: () => void = () => undefined;
    vi.mocked(saveFile).mockReturnValue(
      new Promise((resolve) => (answer = () => resolve({ ...slicerProject, revision: 'r2' }))),
    );
    return () => act(async () => answer());
  };

  it('starts every save from the revision of the one before', async () => {
    vi.mocked(saveFile)
      .mockResolvedValueOnce({ ...slicerProject, revision: 'r2' })
      .mockResolvedValue({ ...slicerProject, revision: 'r3' });
    editor();
    await enter('Position X (mm)', '70');
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
    await enter('Position X (mm)', '75');
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(2));
    expect(vi.mocked(saveFile).mock.calls.map(([, , patch]) => patch.revision)).toEqual(['r1', 'r2']);
  });

  it('shows that the file was changed elsewhere instead of saving over it', async () => {
    vi.mocked(saveFile).mockRejectedValue(new PrintersApiError('Changed.', 409, 'project_changed'));
    vi.mocked(fetchFileOn).mockResolvedValue({ ...slicerProject, objects: [{ ...plateObject, x: 90 }] });
    editor();
    await enter('Position X (mm)', '70');
    expect(await screen.findByText('Changed elsewhere')).toBeTruthy();
    expect(screen.queryByText('Your last change is not saved.')).toBeNull();
    fireEvent.click(button('Load again'));
    await waitFor(async () => expect((await field('Position X (mm)')).value).toBe('90'));
    expect(screen.queryByText('Changed elsewhere')).toBeNull();
  });

  it('holds back what is changed during an upload and saves it together with the new model', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const arrive = slowUpload();
    editor();
    await field('Position X (mm)');
    upload();
    await pass(100);
    expect(button('Change').disabled).toBe(true);
    await enter('Position X (mm)', '70');
    await pass(2_000);
    expect(saveFile).not.toHaveBeenCalled();

    await arrive({ ...withLid, writes: uploadWrites(), revision: 'r2' });
    await waitFor(() => expect(saveFile).toHaveBeenCalled());
    await pass(2_000);
    for (const [, , patch] of vi.mocked(saveFile).mock.calls) {
      expect(patch.objects?.map(({ name, x }) => [name, x])).toEqual([
        ['bracket', 70],
        ['lid', 150],
      ]);
    }
    expect(vi.mocked(saveFile).mock.calls[0][2].revision).toBe('r2');
    expect(button('Change').disabled).toBe(false);
  });

  it('takes nothing over from an upload when the file was changed elsewhere meanwhile', async () => {
    const arrive = slowUpload();
    editor();
    await field('Position X (mm)');
    upload();
    await waitFor(() => expect(addModel).toHaveBeenCalled());
    await arrive({ ...withLid, writes: { common: 'another', printer: null }, revision: 'r8' });
    expect(await screen.findByText('Changed elsewhere')).toBeTruthy();
    expect(screen.queryByRole('option', { name: /lid$/ })).toBeNull();
  });

  it('lets the person go without a question once the change under way is saved', async () => {
    const answer = slowSave();
    const { router } = editor();
    await enter('Position X (mm)', '70');
    await act(() => router.navigate('/elsewhere'));
    expect(router.state.location.pathname).toBe('/');
    expect(saveFile).toHaveBeenCalledTimes(1);
    await answer();
    await waitFor(() => expect(router.state.location.pathname).toBe('/elsewhere'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('asks when saving takes long', async () => {
    slowSave();
    const { router } = editor();
    await enter('Position X (mm)', '70');
    await act(() => router.navigate('/elsewhere'));
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });
});

it('slices nothing before every model is loaded, and takes no picture without one that cannot be', async () => {
  let load: (bytes: ArrayBuffer) => void = () => undefined;
  let refuse: (reason: Error) => void = () => undefined;
  vi.mocked(fetchMesh).mockImplementation((_file, id) =>
    id === 'm1'
      ? new Promise((resolve) => (load = resolve))
      : new Promise((_, reject) => (refuse = () => reject(new PrintersApiError('Gone.', 404)))),
  );
  editor({
    meshes: [mesh({}), mesh({ id: 'm2' })],
    objects: [plateObject, { ...plateObject, id: 'o2', meshId: 'm2' }],
  });
  await waitFor(() => expect(fetchMesh).toHaveBeenCalledTimes(2));
  await act(async () => load(meshBytes(20, 20)));
  expect(button('Slice').disabled).toBe(true);
  await act(async () => refuse(new Error()));
  await waitFor(() => expect(button('Slice').disabled).toBe(false));
  vi.mocked(sliceFile).mockResolvedValue(doneJob);
  fireEvent.click(button('Slice'));
  await waitFor(() => expect(sliceFile).toHaveBeenCalled());
  expect(vi.mocked(sliceFile).mock.calls[0][3]).toBeNull();
});

it('says that the result was deleted when a tab that still shows it tries to start it', async () => {
  vi.mocked(fetchJob).mockResolvedValue(doneJob);
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(startPrint).mockRejectedValue(new PrintersApiError('The file does not exist.', 404, 'file_missing'));
  editor();
  await pickTool('Print');
  fireEvent.click(await screen.findByRole('checkbox', { name: /print bed/i }));
  fireEvent.click(button('Start print'));
  expect(await screen.findByText('The sliced result was deleted. Slice again.')).toBeTruthy();
  expect(button('Start print').disabled).toBe(true);
  expect(screen.queryByText('The file does not exist.')).toBeNull();
});

it('says whose files hold the result of another person’s file', async () => {
  vi.mocked(fetchJob).mockResolvedValue(doneJob);
  mount(
    <ProjectEditor
      project={slicerProject}
      context={slicerContext}
      isOwn={false}
      isNewHere={false}
      backTo="/printer-slicer"
      onPrinter={vi.fn()}
    />,
  );
  expect(await screen.findByText(/In that person’s files and ready for/)).toBeTruthy();
  expect(screen.queryByText(/My files/)).toBeNull();
});

it.each([true, false])(
  'changes the printer once the file is saved, unless the person left (stays: %s)',
  async (stays) => {
    vi.mocked(fetchStandings).mockResolvedValue([
      {
        id: 4,
        name: 'other printer',
        resourceId: null,
        online: true,
        extensions: [],
        slices: true,
        volume: null,
        state: 'none',
      },
    ]);
    let answer = () => undefined as void;
    vi.mocked(saveFile).mockImplementation(() => new Promise((resolve) => (answer = () => resolve(slicerProject))));
    const onPrinter = vi.fn();
    const { unmount } = mount(
      <ProjectEditor
        project={slicerProject}
        context={slicerContext}
        isOwn
        isNewHere={false}
        backTo="/printer-slicer"
        onPrinter={onPrinter}
      />,
    );
    await enter('Position X (mm)', '70');
    fireEvent.click(button('Change'));
    fireEvent.click(await screen.findByRole('option', { name: /other printer/ }));
    const change = document.querySelector('[data-cy=printers-slicer-change]') as HTMLElement;
    await waitFor(() => expect(change.getAttribute('data-pending')).toBe('true'));
    expect(onPrinter).not.toHaveBeenCalled();
    if (!stays) unmount();
    await act(async () => answer());
    if (stays) await waitFor(() => expect(onPrinter).toHaveBeenCalledWith(4));
    else expect(onPrinter).not.toHaveBeenCalled();
  },
);
