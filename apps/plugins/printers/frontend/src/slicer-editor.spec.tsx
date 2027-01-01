// @vitest-environment jsdom
// The editor of a project and what follows it: the plate, placing copies, saving, the result and the start.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { PerspectiveCamera, Scene } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectView, SlicerContext } from '../../shared/slicer/types';
import { fetchFiles, fetchMachineView, PrintersApiError, startPrint, uploadFile } from './api';
import { UploadButton } from './shared/UploadButton';
import { ProjectEditor } from './slicer/ProjectEditor';
import { createPlateScene } from './slicer/scene/plateScene';
import { createStage } from './slicer/scene/stage';
import { createFile, fetchJob, fetchMesh, fetchProfiles, fetchSlicer, saveFile, sliceFile } from './slicer/slicerApi';
import { SlicerPage } from './slicer/SlicerPage';
import {
  doneJob as done,
  meshBytes as meshOf,
  nozzleProfiles,
  plateObject as object,
  slicerContext as context,
  slicerNozzle,
  slicerProject as project,
  pickTool,
  toolField,
  turnPart,
  stubLayout,
} from './slicer.test-utils';
import { machineView, mount, printerFile } from './test-utils';

const picture = new Blob(['png']);
const dispose = vi.fn();

vi.mock('./slicer/scene/webgl', () => ({ hasWebGl: () => true, isWeakDevice: () => false }));
vi.mock('./slicer/scene/stage', () => ({ createStage: vi.fn() }));
vi.mock('./slicer/LayerView', () => ({ LayerView: () => <div data-testid="layers" /> }));
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchFiles: vi.fn(),
  fetchMachineView: vi.fn(),
  startPrint: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  createFile: vi.fn(),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  fetchProfiles: vi.fn(),
  fetchSlicer: vi.fn(),
  saveFile: vi.fn(),
  sliceFile: vi.fn(),
}));

const update = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  stubLayout();
  const camera = new PerspectiveCamera(40, 1, 1, 2000);
  camera.position.set(40, 40, 400);
  camera.lookAt(40, 40, 0);
  camera.updateMatrixWorld();
  vi.mocked(createStage).mockImplementation((host) => {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    host.replaceChildren(canvas);
    return {
      scene: new Scene(),
      camera,
      controls: { enabled: true, enableRotate: true, enablePan: true } as never,
      canvas,
      draw: update,
      setOverlay: vi.fn(),
      setInsets: vi.fn(),
      lookAt: vi.fn(),
      picture: () => Promise.resolve(picture),
      dispose,
    };
  });
  vi.mocked(fetchMesh).mockImplementation(async () => meshOf(50, 50));
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(fetchProfiles).mockResolvedValue(nozzleProfiles);
  vi.mocked(fetchFiles).mockResolvedValue([{ ...printerFile, id: 9 }]);
  vi.mocked(fetchSlicer).mockResolvedValue(context);
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(saveFile).mockResolvedValue(project);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const editor = (patch: Partial<ProjectView> = {}, allowed: Partial<SlicerContext> = {}) =>
  mount(
    <ProjectEditor
      project={{ ...project, ...patch }}
      context={{ ...context, ...allowed }}
      isOwn
      isNewHere={false}
      backTo="/printer-slicer"
      onPrinter={vi.fn()}
    />,
  );

it('keeps the plate behind the layers, so slicing again stores its picture', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  vi.mocked(sliceFile).mockResolvedValue({ ...done, id: 2, state: 'waiting', stats: null });
  editor();
  await waitFor(() => expect(createStage).toHaveBeenCalled());
  fireEvent.click(await screen.findByRole('radio', { name: 'Preview' }));
  expect(screen.getByTestId('layers')).toBeTruthy();
  expect(dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('radio', { name: 'Prepare' }));
  fireEvent.click(await screen.findByRole('option', { name: /^Strong/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Slice again' }));
  await waitFor(() => expect(sliceFile).toHaveBeenCalledWith(5, 3, 'r1', picture));
});

it('places a copy beside the others and leaves them where they are', async () => {
  editor();
  await pickTool('Copy');
  await waitFor(() => expect(saveFile).toHaveBeenCalled());
  const [first, second] = vi.mocked(saveFile).mock.calls[0][2].objects ?? [];
  expect(first).toMatchObject({ x: 40, y: 40 });
  expect(second?.x !== 40 || second?.y !== 40).toBe(true);
});

it('copies on a plain-HTTP instance, where browsers offer no randomUUID', async () => {
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    throw new TypeError('crypto.randomUUID is not a function');
  });
  editor();
  await pickTool('Copy');
  await waitFor(() => expect(saveFile).toHaveBeenCalled());
  const [first, second] = vi.mocked(saveFile).mock.calls[0][2].objects ?? [];
  expect(second?.id).toMatch(/^[0-9a-f]{32}$/);
  expect(second?.id).not.toBe(first?.id);
});

it('adds no copy without room for it and forgets the message at the next change', async () => {
  vi.mocked(fetchMesh).mockImplementation(async () => meshOf(170, 170));
  editor({ objects: [{ ...object, x: 90, y: 90 }] });
  await pickTool('Copy');
  expect(screen.getByText(/no free space/)).toBeTruthy();
  expect(screen.getAllByRole('option', { name: /bracket$/ })).toHaveLength(1);
  await turnPart();
  expect(screen.queryByText(/no free space/)).toBeNull();
});

it('refuses a size the server would not keep and says the limits', async () => {
  editor();
  const size = await toolField('Size (%)');
  fireEvent.change(size, { target: { value: '1000000' } });
  fireEvent.blur(size);
  expect(screen.getByText('The size can be 0.1 % to 100,000 %.')).toBeTruthy();
});

it('keeps the tabs over the plate when a change outdates the result, and clears a size warning', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  editor();
  const layers = await screen.findByRole('radio', { name: 'Preview' });
  const size = await toolField('Size (%)');
  fireEvent.change(size, { target: { value: '1000000' } });
  fireEvent.blur(size);
  await turnPart();
  expect(screen.queryByText(/The size can be/)).toBeNull();
  expect(screen.getByRole('radio', { name: 'Preview' })).toBe(layers);
  expect((layers as HTMLButtonElement).disabled).toBe(true);
});

it('keeps settings the person may not use on this printer, and names them', async () => {
  editor({ choices: { ...project.choices, advanced: { wall_loops: 5 } } }, { advanced: false });
  expect(screen.getByText(/Not available to you on this printer: Walls/)).toBeTruthy();
  await turnPart();
  await waitFor(() => expect(saveFile).toHaveBeenCalled());
  expect(vi.mocked(saveFile).mock.calls[0][2].choices?.advanced).toEqual({ wall_loops: 5 });
});

it('warns before the page is left with an unsaved change and tries a failed save again', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.mocked(saveFile).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(project);
    editor();
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      act(() => void window.dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    await turnPart();
    expect(leave()).toBe(true);
    expect(await screen.findByText('Your last change is not saved.')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(saveFile).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Your last change is not saved.')).toBeNull();
    expect(leave()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('prints from the slicer with the slots of the plate and stays there', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  vi.mocked(startPrint).mockResolvedValue(undefined as never);
  const capabilities = [...machineView.capabilities, 'materials' as const];
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, capabilities, state: 'idle' });
  const { router } = editor();
  await pickTool('Print');
  fireEvent.click(await screen.findByRole('checkbox', { name: 'The print bed is empty and clean' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start print' }));
  await waitFor(() =>
    expect(startPrint).toHaveBeenCalledWith(3, { fileId: 9, plate: 1, bedConfirmed: true, materialMapping: [0] }),
  );
  expect(await screen.findByText(/The print was started/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Open resource' })).toBeTruthy();
  expect(router.state.location.pathname).toBe('/');
});

it('says that the print was started only as long as it runs', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  const shows = (patch: object) => vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, ...patch });
  shows({ state: 'idle' });
  vi.mocked(startPrint).mockImplementation(async () => {
    shows({ state: 'idle', starting: 'sending' });
    return undefined as never;
  });
  const { client } = editor();
  const read = () => act(() => client.invalidateQueries());
  await pickTool('Print');
  fireEvent.click(await screen.findByRole('checkbox', { name: 'The print bed is empty and clean' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start print' }));
  expect(await screen.findByText(/being sent/)).toBeTruthy();
  shows({ state: 'printing' });
  await read();
  expect(await screen.findByText(/The print was started/)).toBeTruthy();
  // The note goes and comes back with the change, and leaves the focus where the person works.
  const input = await toolField('Position X (mm)');
  const type = (value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };
  const before = input.value;
  input.focus();
  type('60');
  await waitFor(() => expect(screen.queryByText(/The print was started/)).toBeNull());
  type(before);
  expect(await screen.findByText(/The print was started/)).toBeTruthy();
  expect(document.activeElement).toBe(input);
  shows({ state: 'idle' });
  await read();
  await waitFor(() => expect(screen.queryByText(/The print was started/)).toBeNull());
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Print' }).disabled).toBe(false);
});

it.each([
  [{ online: false }, /not reachable/],
  [{ state: 'printing' as const }, /busy with a print/],
])('says why it cannot be started: %o', async (patch, reason) => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle', ...patch });
  editor();
  expect(await screen.findByText(reason)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Print' }).disabled).toBe(true);
});

it('says that a page does not exist without asking for it', async () => {
  const { Route, Routes } = await import('react-router-dom');
  mount(
    <Routes>
      <Route path="/printer-slicer/:fileId" element={<SlicerPage />} />
    </Routes>,
    '/printer-slicer/abc',
  );
  expect(screen.getByText(/This page does not exist/)).toBeTruthy();
  expect(fetchSlicer).not.toHaveBeenCalled();
});

it('keeps the refusal of the file type when a sliced file cannot be taken', async () => {
  vi.mocked(uploadFile).mockRejectedValue(new PrintersApiError('This printer takes G-code.', 400, 'file_type'));
  vi.mocked(createFile).mockRejectedValue(new PrintersApiError('Sliced already.', 400, 'model_sliced'));
  mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await waitFor(() =>
    expect((document.querySelector('input[type=file]') as HTMLInputElement).accept).toContain('.stl'),
  );
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['x'], 'part.3mf')] } });
  expect(await screen.findByText(/This printer takes G-code/)).toBeTruthy();
  expect(screen.queryByText(/Sliced already/)).toBeNull();
});

it('hands a drag over to the view when a second finger arrives', () => {
  const events = { onSelect: vi.fn(), onChange: vi.fn(), onTurn: vi.fn(), onSize: vi.fn() };
  const host = document.createElement('div');
  const scene = createPlateScene(host, slicerNozzle.volume, events);
  const stage = vi.mocked(createStage).mock.results[0].value as ReturnType<typeof createStage>;
  scene.update({
    objects: [object],
    meshes: new Map([
      ['m1', { positions: Float32Array.from([-30, -30, 0, 30, -30, 0, 0, 30, 0]), states: new Uint8Array(1) }],
    ]),
    colors: new Map([['o1', ['#ff0000']]]),
    marked: new Set(),
    selected: 'o1',
    tool: null,
  });
  stage.scene.updateMatrixWorld();
  const pointer = (type: string, at: number, isPrimary = true) => {
    const event = new MouseEvent(type, { clientX: at, clientY: 50, button: 0 });
    Object.defineProperty(event, 'isPrimary', { value: isPrimary });
    stage.canvas.dispatchEvent(event);
  };
  pointer('pointerdown', 50);
  // The controls stay on, so they count this finger.
  expect(stage.controls).toMatchObject({ enabled: true, enableRotate: false });
  pointer('pointermove', 70);
  expect(events.onChange).toHaveBeenCalledTimes(1);
  pointer('pointerdown', 20, false);
  expect(stage.controls).toMatchObject({ enableRotate: true, enablePan: true });
  // The object goes back to where the drag began, and the first finger drags no more.
  expect(events.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ x: 40, y: 40 }), 1);
  pointer('pointermove', 90);
  expect(events.onChange).toHaveBeenCalledTimes(2);
});
