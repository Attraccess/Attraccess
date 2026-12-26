// @vitest-environment jsdom
// The editor of a project and what follows it: the plate, placing copies, saving, the result and the start.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { PerspectiveCamera, Scene } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { JobView, PlateObject, ProjectView, SlicerContext } from '../../shared/slicer/types';
import { fetchMachineView, PrintersApiError, startPrint, uploadFile } from './api';
import { UploadButton } from './shared/UploadButton';
import { ProjectEditor } from './slicer/ProjectEditor';
import { createPlateScene } from './slicer/scene/plateScene';
import { createStage } from './slicer/scene/stage';
import { createProject, fetchJob, fetchMesh, fetchSlicer, saveProject, saveResult } from './slicer/slicerApi';
import { SlicerPage } from './slicer/SlicerPage';
import { machineView, mount } from './test-utils';

const picture = new Blob(['png']);
const dispose = vi.fn();

vi.mock('./slicer/scene/webgl', () => ({ hasWebGl: () => true, isWeakDevice: () => false }));
vi.mock('./slicer/scene/stage', () => ({ createStage: vi.fn() }));
vi.mock('./slicer/LayerView', () => ({ LayerView: () => <div data-testid="layers" /> }));
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  fetchMachineView: vi.fn(),
  startPrint: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock('./slicer/slicerApi', async (original) => ({
  ...(await original<typeof import('./slicer/slicerApi')>()),
  createProject: vi.fn(),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  fetchSlicer: vi.fn(),
  saveProject: vi.fn(),
  saveResult: vi.fn(),
}));

/** One upright triangle of the given width and depth, as the API sends a mesh. */
function meshOf(width: number, depth: number): ArrayBuffer {
  const data = new ArrayBuffer(4 + 36 + 1);
  new DataView(data).setUint32(0, 1, true);
  new Float32Array(data, 4, 9).set([0, 0, 0, width, 0, 0, 0, depth, 10]);
  return data;
}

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

const object: PlateObject = {
  id: 'o1',
  meshId: 'm1',
  name: 'bracket',
  x: 40,
  y: 40,
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
  slot: null,
  paintSlots: [],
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
      size: [50, 50, 10],
      color: null,
      paintColors: [],
      colorsDropped: false,
    },
  ],
  objects: [object],
  choices: { quality: 'standard', strength: 'normal', supports: false, material: null, advanced: {} },
  lastUsedAt: '2026-01-02T10:00:00.000Z',
};

const done: JobView = {
  id: 1,
  projectId: 5,
  state: 'done',
  error: null,
  notices: [],
  stats: { durationSeconds: 60, grams: 3, wasteGrams: null, layers: 10, filaments: [] },
  outdated: false,
  fileId: null,
};

const update = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  // Asked for by the tabs' moving indicator.
  Element.prototype.getAnimations = () => [];
  // jsdom has neither; the plate scene needs a canvas to listen on.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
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
      picture: () => Promise.resolve(picture),
      dispose,
    };
  });
  vi.mocked(fetchMesh).mockImplementation(async () => meshOf(50, 50));
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(fetchSlicer).mockResolvedValue(context);
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle' });
  vi.mocked(saveProject).mockResolvedValue(project);
  vi.mocked(saveResult).mockResolvedValue({ fileId: 9 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const editor = (patch: Partial<ProjectView> = {}, allowed: Partial<SlicerContext> = {}) =>
  mount(<ProjectEditor project={{ ...project, ...patch }} context={{ ...context, ...allowed }} />);

it('keeps the plate behind the layers, so saving stores its picture', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  editor();
  await waitFor(() => expect(createStage).toHaveBeenCalled());
  fireEvent.click(await screen.findByRole('tab', { name: 'Layers' }));
  expect(screen.getByTestId('layers')).toBeTruthy();
  expect(dispose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save to My files' }));
  await waitFor(() => expect(saveResult).toHaveBeenCalledWith(3, 5, 1, picture));
});

it('places a copy beside the others and leaves them where they are', async () => {
  editor();
  fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
  await waitFor(() => expect(saveProject).toHaveBeenCalled());
  const [first, second] = vi.mocked(saveProject).mock.calls[0][2].objects ?? [];
  expect(first).toMatchObject({ x: 40, y: 40 });
  expect(second?.x !== 40 || second?.y !== 40).toBe(true);
});

it('adds no copy without room for it and forgets the message at the next change', async () => {
  vi.mocked(fetchMesh).mockImplementation(async () => meshOf(170, 170));
  editor({ objects: [{ ...object, x: 90, y: 90 }] });
  fireEvent.click(await screen.findByRole('button', { name: 'Copy' }));
  expect(screen.getByText(/no free space/)).toBeTruthy();
  expect(screen.getAllByText('bracket')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Turn around Z' }));
  expect(screen.queryByText(/no free space/)).toBeNull();
});

it('refuses a size the server would not keep and says the limits', async () => {
  editor();
  const size = await screen.findByRole('textbox', { name: 'Size (%)' });
  fireEvent.change(size, { target: { value: '1000000' } });
  fireEvent.blur(size);
  expect(screen.getByText('The size can be 0.1 % to 100,000 %.')).toBeTruthy();
});

it('keeps the tabs over the plate when a change outdates the result, and clears a size warning', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  editor();
  const layers = await screen.findByRole('tab', { name: 'Layers' });
  const size = screen.getByRole('textbox', { name: 'Size (%)' });
  fireEvent.change(size, { target: { value: '1000000' } });
  fireEvent.blur(size);
  fireEvent.click(screen.getByRole('button', { name: 'Turn around Z' }));
  expect(screen.queryByText(/The size can be/)).toBeNull();
  expect(screen.getByRole('tab', { name: 'Layers' })).toBe(layers);
  expect(layers.getAttribute('aria-disabled')).toBe('true');
});

it('drops changed settings the person may no longer use, and says so', async () => {
  editor({ choices: { ...project.choices, advanced: { wall_loops: 5 } } }, { advanced: false });
  expect(screen.getByText(/were removed from this project/)).toBeTruthy();
  await waitFor(() => expect(saveProject).toHaveBeenCalled());
  expect(vi.mocked(saveProject).mock.calls[0][2].choices?.advanced).toEqual({});
});

it('warns before the page is left with an unsaved change and tries a failed save again', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    vi.mocked(saveProject).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(project);
    editor();
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      act(() => void window.dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn around Z' }));
    expect(leave()).toBe(true);
    expect(await screen.findByText('Your last change is not saved.')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(saveProject).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Your last change is not saved.')).toBeNull();
    expect(leave()).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('offers the material chooser when the start needs one', async () => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  vi.mocked(startPrint).mockRejectedValue(new PrintersApiError('Choose.', 400, 'mapping_needed'));
  editor();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'The print bed is empty and clean' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start print' }));
  expect(await screen.findByRole('button', { name: 'Choose materials and start' })).toBeTruthy();
});

it.each([
  [{ online: false }, /not reachable/],
  [{ state: 'printing' as const }, /busy with a print/],
  [{ rights: { ...machineView.rights, hasSession: false, start: false } }, /needs a running session/],
])('says why it cannot be started: %o', async (patch, reason) => {
  vi.mocked(fetchJob).mockResolvedValue(done);
  vi.mocked(fetchMachineView).mockResolvedValue({ ...machineView, state: 'idle', ...patch });
  editor();
  expect(await screen.findByText(reason)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start print' })).toBeNull();
});

it('says that a page does not exist without asking for it', async () => {
  const { Route, Routes } = await import('react-router-dom');
  mount(
    <Routes>
      <Route path="/printer-slicer/:printerId/:projectId" element={<SlicerPage />} />
    </Routes>,
    '/printer-slicer/4/abc',
  );
  expect(screen.getByText(/This page does not exist/)).toBeTruthy();
  expect(fetchSlicer).not.toHaveBeenCalled();
});

it('keeps the refusal of the file type when a sliced file cannot be taken', async () => {
  vi.mocked(uploadFile).mockRejectedValue(new PrintersApiError('This printer takes G-code.', 400, 'file_type'));
  vi.mocked(createProject).mockRejectedValue(new PrintersApiError('Sliced already.', 400, 'model_sliced'));
  mount(<UploadButton printerId={3} accept={['.gcode']} onUploaded={vi.fn()} />);
  await screen.findByRole('button', { name: 'Slicer' });
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['x'], 'part.3mf')] } });
  expect(await screen.findByText(/This printer takes G-code/)).toBeTruthy();
  expect(screen.queryByText(/Sliced already/)).toBeNull();
});

it('hands a drag over to the view when a second finger arrives', () => {
  const events = { onSelect: vi.fn(), onChange: vi.fn() };
  const host = document.createElement('div');
  const scene = createPlateScene(host, context.volume, events);
  const stage = vi.mocked(createStage).mock.results[0].value as ReturnType<typeof createStage>;
  scene.update({
    objects: [object],
    meshes: new Map([
      ['m1', { positions: Float32Array.from([-30, -30, 0, 30, -30, 0, 0, 30, 0]), states: new Uint8Array(1) }],
    ]),
    colors: new Map([['o1', ['#ff0000']]]),
    marked: new Set(),
    selected: 'o1',
    layFlat: false,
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
  expect(events.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ x: 40, y: 40 }));
  pointer('pointermove', 90);
  expect(events.onChange).toHaveBeenCalledTimes(2);
});
