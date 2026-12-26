// @vitest-environment jsdom
// What a person changes in the editor stays, whatever arrives from the server meanwhile, and what it says is true.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MeshInfo, PlateObject, ProjectView, SlicerContext } from '../../../shared/slicer/types';
import { fetchMachineView, PrintersApiError } from '../api';
import { doneJob, meshBytes, plateObject, slicerContext, slicerProject } from '../slicer.test-utils';
import { machineView, mount } from '../test-utils';
import { ProjectEditor } from './ProjectEditor';
import { addModel, cancelJob, fetchJob, fetchMesh, saveProject, sliceProject } from './slicerApi';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  fetchMachineView: vi.fn(),
}));
vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  addModel: vi.fn(),
  cancelJob: vi.fn(),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  saveProject: vi.fn(),
  sliceProject: vi.fn(),
}));

const waiting = { ...doneJob, state: 'waiting' as const, stats: null };
const second: PlateObject = { ...plateObject, id: 'o2', name: 'cover', x: 120, y: 120 };
const mesh = (patch: Partial<MeshInfo>): MeshInfo => ({ ...slicerProject.meshes[0], ...patch });

beforeEach(() => {
  vi.resetAllMocks();
  // Asked for by the tabs, which jsdom cannot measure.
  Element.prototype.getAnimations = () => [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchMachineView).mockResolvedValue(machineView);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(saveProject).mockImplementation(async (_printer, _id, patch) => ({ ...slicerProject, ...patch }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const editor = (patch: Partial<ProjectView> = {}, allowed: Partial<SlicerContext> = {}) =>
  mount(<ProjectEditor project={{ ...slicerProject, ...patch }} context={{ ...slicerContext, ...allowed }} />);
const field = (name: string) => screen.findByRole('textbox', { name }) as Promise<HTMLInputElement>;
const enter = async (name: string, value: string) => {
  const input = await field(name);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const stored = () => vi.mocked(saveProject).mock.lastCall?.[2].objects ?? [];
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('keeps what was changed while a model was uploaded and adds only the new model', async () => {
  let arrive: (view: ProjectView) => void = () => undefined;
  vi.mocked(addModel).mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  editor({ objects: [plateObject, second] });
  await field('Position X (mm)');
  fireEvent.change(document.querySelector('[data-cy=printers-model-input]') as HTMLInputElement, {
    target: { files: [new File(['x'], 'lid.stl')] },
  });
  await waitFor(() => expect(addModel).toHaveBeenCalled());
  await enter('Position X (mm)', '70');

  // The server answers with the plate as it was stored when the upload arrived.
  const lid = { ...plateObject, id: 'o3', meshId: 'm2', name: 'lid', x: 150 };
  await act(async () =>
    arrive({
      ...slicerProject,
      meshes: [mesh({}), mesh({ id: 'm2', name: 'lid' })],
      objects: [plateObject, second, lid],
    }),
  );
  expect(await screen.findByRole('option', { name: 'lid' })).toBeTruthy();
  await waitFor(() => expect(stored()).toHaveLength(3));
  expect(stored().map(({ name, x }) => [name, x])).toEqual([
    ['bracket', 70],
    ['cover', 120],
    ['lid', 150],
  ]);
  await waitFor(() => expect(fetchMesh).toHaveBeenCalledWith(3, 5, 'm2'));
});

it('shows the result of a slice that took over an edit made while it waited', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(sliceProject).mockResolvedValue(waiting);
  editor();
  await field('Position X (mm)');
  vi.mocked(fetchJob).mockResolvedValue(waiting);
  fireEvent.click(button('Slice'));
  await screen.findByText('Waiting to be sliced');
  await enter('Position X (mm)', '70');
  await pass(800);
  expect(saveProject).toHaveBeenCalled();

  vi.mocked(fetchJob).mockResolvedValue(doneJob);
  await pass(1_600);
  expect(await screen.findByRole('button', { name: 'Save to My files' })).toBeTruthy();
});

it('shows no result while the plate has a change the slicer cannot know', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(sliceProject).mockResolvedValue(waiting);
  editor();
  await field('Position X (mm)');
  fireEvent.click(button('Slice'));
  await screen.findByText('Waiting to be sliced');
  let answer: () => void = () => undefined;
  vi.mocked(saveProject).mockReturnValue(new Promise((resolve) => (answer = () => resolve(slicerProject))));
  await enter('Position X (mm)', '70');
  vi.mocked(fetchJob).mockResolvedValue(doneJob);
  await pass(1_600);
  await screen.findByRole('tab', { name: 'Layers' });
  expect(screen.queryByRole('button', { name: 'Save to My files' })).toBeNull();

  // Saved, the server is asked whether the slice still is one of this plate.
  vi.mocked(fetchJob).mockResolvedValue({ ...doneJob, outdated: true });
  const asked = vi.mocked(fetchJob).mock.calls.length;
  await act(async () => answer());
  await waitFor(() => expect(vi.mocked(fetchJob).mock.calls.length).toBeGreaterThan(asked));
  expect(screen.queryByRole('button', { name: 'Save to My files' })).toBeNull();
});

it('loads and judges only the models that are on the plate', async () => {
  const colored = mesh({ id: 'm2', paintColors: ['#ff0000'], colorsDropped: true });
  editor({ meshes: [mesh({}), colored] });
  await field('Position X (mm)');
  expect(vi.mocked(fetchMesh).mock.calls.map(([, , id]) => id)).toEqual(['m1']);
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
  const materials = [
    { name: 'PLA', type: 'PLA' },
    { name: 'Generic PETG', type: 'PETG' },
  ];
  const spool = { slot: 254, name: 'Spool', type: 'PETG', color: null };
  editor({}, { materials, spool });
  expect(await screen.findByRole('button', { name: 'Generic PETG Material' })).toBeTruthy();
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
  fireEvent.click(screen.getByRole('option', { name: 'cover' }));
  fireEvent.blur(await field('Position X (mm)'));
  await waitFor(() => expect(stored().map(({ x }) => x)).toEqual([-12.5, 120]));
  expect((await field('Position X (mm)')).value).toBe('120');
});

it('keeps a change made between typing a number and leaving its field', async () => {
  editor();
  fireEvent.change(await field('Position X (mm)'), { target: { value: '70' } });
  fireEvent.click(button('Turn around Z'));
  fireEvent.blur(await field('Position X (mm)'));
  await waitFor(() => expect(stored()[0]).toMatchObject({ x: 70 }));
  expect(stored()[0].rotation[2]).toBeCloseTo(Math.SQRT1_2);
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
  expect(button('Copy').disabled).toBe(true);
  expect(screen.getByText(/at most 64 objects/)).toBeTruthy();
});

it('asks before an object is deleted and leaves the focus at the list', async () => {
  editor({ objects: [plateObject, second] });
  await field('Position X (mm)');
  fireEvent.click(button('Delete'));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog.textContent).toContain('“bracket” is removed');
  expect(screen.getAllByText('bracket').length).toBeGreaterThan(0);
  fireEvent.click([...dialog.querySelectorAll('button')].find((item) => item.textContent === 'Delete') as HTMLElement);
  await waitFor(() => expect(screen.queryByRole('option', { name: 'bracket' })).toBeNull());
  await waitFor(() => expect(document.activeElement?.closest('[role=listbox]')).toBeTruthy());
});

it('moves the focus from a button that goes away to the one in its place', async () => {
  vi.mocked(sliceProject).mockResolvedValue(waiting);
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
  vi.mocked(saveProject).mockRejectedValue(new PrintersApiError('Not valid.', 400, 'invalid_project'));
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
