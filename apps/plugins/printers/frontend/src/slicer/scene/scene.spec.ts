// @vitest-environment jsdom
// What the 3D views work out: sizes and bounds, taps on the plate, the picture and whether 3D is possible.
import { PerspectiveCamera, Scene, type Mesh, type MeshLambertMaterial } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import * as geometry from '../../../../shared/slicer/geometry';
import type { Placement } from '../../../../shared/slicer/types';
import { plateObject, slicerNozzle } from '../../slicer.test-utils';
import { hasOverhangs, placedBounds, placedSize, type DisplayMesh } from './meshData';
import { pictureOf } from './picture';
import { createPlateScene, type PlateTool } from './plateScene';
import { shaded } from './shaded';
import { createStage } from './stage';

vi.mock('./stage', () => ({ createStage: vi.fn() }));

afterEach(() => void vi.restoreAllMocks());

const meshOf = (...positions: number[]): DisplayMesh => ({
  positions: Float32Array.from(positions),
  states: new Uint8Array(positions.length / 9),
});

it('finds the same bounds without moving every vertex', () => {
  const mesh = meshOf(0.1, 0.2, 0.3, 17.7, 1.1, 0, 3.3, 29.9, 12.7, -4.1, 0, 5, 3, 3, 3, 8.8, -7.7, 21.3);
  const tilted: Placement = {
    x: 33.3,
    y: -71.7,
    rotation: geometry.axisRotation(0, 33),
    scale: [1.3, 1.3, 1.3],
  };
  const flat: Placement = { ...tilted, rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  for (const placement of [tilted, flat, { ...tilted, x: 0.1, y: 1e-3 }, { ...flat, x: 90 }]) {
    const expected = geometry.boundsOf(geometry.placedPositions(mesh.positions, placement));
    expect(placedBounds(mesh, placement)).toEqual(expected);
    const size = placedSize(mesh, placement);
    size.forEach((value, axis) => expect(value).toBeCloseTo(expected.max[axis] - expected.min[axis], 9));
  }
});

it('tells faces that hang in the air from those on the plate, anew for every orientation', () => {
  // A 20 x 20 mm triangle that looks down, 10 mm above the lowest point of a small one.
  const mesh = meshOf(0, 0, 10, 0, 20, 10, 20, 0, 10, 0, 0, 0, 1, 0, 0, 0, 1, 0);
  const upright: Placement = { x: 0, y: 0, rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
  expect(hasOverhangs(mesh, upright)).toBe(true);
  expect(hasOverhangs(mesh, { ...upright, rotation: [1, 0, 0, 0] })).toBe(false);
  expect(hasOverhangs(mesh, { ...upright, scale: [0.5, 0.5, 0.5] })).toBe(false);
});

/** A plate seen from above with one flat object under the pointer at 50, 50. */
function plate(tool: PlateTool | null = null) {
  const camera = new PerspectiveCamera(40, 1, 1, 2000);
  camera.position.set(40, 40, 400);
  camera.lookAt(40, 40, 0);
  camera.updateMatrixWorld();
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  const stage = {
    scene: new Scene(),
    camera,
    controls: {},
    canvas,
    draw: vi.fn(),
    setOverlay: vi.fn(),
    setInsets: vi.fn(),
    lookAt: vi.fn(),
    picture: vi.fn(),
    dispose: vi.fn(),
  };
  vi.mocked(createStage).mockReturnValue(stage as never);
  const events = { onSelect: vi.fn(), onChange: vi.fn(), onTurn: vi.fn(), onSize: vi.fn() };
  const scene = createPlateScene(document.createElement('div'), slicerNozzle.volume, events);
  const state = {
    objects: [plateObject],
    meshes: new Map([['m1', meshOf(-30, -30, 0, 30, -30, 0, 0, 30, 0)]]),
    colors: new Map([['o1', ['#ff0000']]]),
    marked: new Set<string>(),
    selected: null,
    tool,
  };
  scene.update(state);
  stage.scene.updateMatrixWorld();
  const pointer = (type: string, at: number) => {
    const event = new MouseEvent(type, { clientX: at, clientY: 50, button: 0 });
    Object.defineProperty(event, 'isPrimary', { value: true });
    canvas.dispatchEvent(event);
  };
  return { scene, state, stage, events, pointer };
}

it('selects what is tapped, and nothing after the view was turned', () => {
  const { events, pointer } = plate();
  pointer('pointerdown', 50);
  pointer('pointerup', 52);
  expect(events.onSelect).toHaveBeenLastCalledWith('o1');
  pointer('pointerdown', 2);
  pointer('pointerup', 2);
  expect(events.onSelect).toHaveBeenLastCalledWith(null);
  pointer('pointerdown', 50);
  pointer('pointermove', 80);
  pointer('pointerup', 80);
  expect(events.onSelect).toHaveBeenCalledTimes(2);
  expect(events.onChange).not.toHaveBeenCalled();
});

it('tells the changes of one drag as one gesture, and the next drag as another', () => {
  const { scene, state, events, pointer } = plate();
  scene.update({ ...state, selected: 'o1' });
  for (const [from, ...path] of [
    [50, 60, 70],
    [50, 40, 30],
  ]) {
    pointer('pointerdown', from);
    path.forEach((at) => pointer('pointermove', at));
    pointer('pointerup', path[1]);
  }
  const [a, b, c, d] = events.onChange.mock.calls.map(([, gesture]) => gesture);
  expect([a === b, b === c, c === d]).toEqual([true, false, true]);
});

it('turns a tapped face onto the plate', () => {
  const { events, pointer } = plate('flat');
  pointer('pointerdown', 50);
  pointer('pointerup', 50);
  // The face looks up: half a turn brings it down.
  expect(events.onChange.mock.calls[0][0]).toMatchObject({ id: 'o1', rotation: [1, 0, 0, 0] });
});

it('paints an object that does not fit red all over, and in its own colours again once it does', () => {
  const { scene, state, stage } = plate();
  const material = (stage.scene.children[0] as Mesh).material as MeshLambertMaterial;
  expect(material.vertexColors).toBe(true);
  scene.update({ ...state, marked: new Set(['o1']) });
  // Not red added to the colour of its own: that leaves a white object pale pink.
  expect([material.vertexColors, material.color.getHexString(), material.emissive.getHex()]).toEqual([
    false,
    'd9363e',
    0,
  ]);
  scene.update(state);
  expect([material.vertexColors, material.color.getHexString()]).toEqual([true, 'ffffff']);
});

it('draws pure black and white a little less so, for light and shade to show the shape', () => {
  expect([shaded('#000000').getHexString(), shaded('#ffffff').getHexString()]).toEqual(['2b2b2b', 'ebebeb']);
  expect(shaded('#1f8a70').getHexString()).toBe('1f8a70');
});

it('takes objects off the scene that are off the plate', () => {
  const { scene, state, stage } = plate();
  expect(stage.scene.children).toHaveLength(1);
  scene.update({ ...state, objects: [] });
  expect(stage.scene.children).toHaveLength(0);
});

it.each([
  [1600, 900, 512, 288],
  [300, 400, 300, 400],
])('scales a %i x %i view down to a small picture', async (width, height, smallWidth, smallHeight) => {
  const drawImage = vi.fn();
  const blob = new Blob(['png']);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(blob));
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  expect(await pictureOf(canvas)).toBe(blob);
  expect(drawImage).toHaveBeenCalledWith(canvas, 0, 0, smallWidth, smallHeight);
});

it('tries 3D once per page and gives the context back', async () => {
  vi.resetModules();
  const loseContext = vi.fn();
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ getExtension: () => ({ loseContext }) } as never);
  const { hasWebGl } = await import('./webgl');
  expect([hasWebGl(), hasWebGl()]).toEqual([true, true]);
  expect(getContext).toHaveBeenCalledTimes(1);
  expect(loseContext).toHaveBeenCalledTimes(1);
});
