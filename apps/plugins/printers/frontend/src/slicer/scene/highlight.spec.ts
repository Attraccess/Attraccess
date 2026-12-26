// What the selection is drawn with, against a stand-in for the GPU.
import {
  BoxGeometry,
  Mesh,
  PerspectiveCamera,
  Vector2,
  type BufferGeometry,
  type InterleavedBufferAttribute,
  type Scene,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { expect, it, vi } from 'vitest';
import { createHighlight } from './highlight';

const renderer = () =>
  ({
    autoClear: true,
    getSize: (size: Vector2) => size.set(400, 300),
    getPixelRatio: () => 2,
    setRenderTarget: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
  }) as unknown as WebGLRenderer;

const cameraAt = (z: number) => {
  const camera = new PerspectiveCamera(50, 4 / 3, 1, 5000);
  camera.position.set(0, 0, z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
};

it('draws nothing without a selected object', () => {
  const highlight = createHighlight();
  const gpu = renderer();
  highlight.render(gpu, cameraAt(400));
  highlight.set(null);
  highlight.render(gpu, cameraAt(400));
  expect(gpu.render).not.toHaveBeenCalled();
  highlight.dispose();
});

it('draws the outline only around the object, and leaves the renderer as it was', () => {
  const highlight = createHighlight();
  const gpu = renderer();
  highlight.set(new Mesh<BufferGeometry>(new BoxGeometry(30, 30, 30)));
  highlight.render(gpu, cameraAt(400));
  // The mask, the frame on the plate and the outline.
  expect(gpu.render).toHaveBeenCalledTimes(3);
  const [x, y, width, height] = vi.mocked(gpu.setScissor).mock.calls[0] as unknown as number[];
  expect(x).toBeGreaterThan(100);
  expect(y).toBeGreaterThan(50);
  expect(width).toBeLessThan(120);
  expect(height).toBeLessThan(120);
  expect(gpu.autoClear).toBe(true);

  // From inside the object a corner is behind the camera: the whole view then.
  highlight.render(gpu, cameraAt(5));
  expect(vi.mocked(gpu.setScissor).mock.calls[1]).toEqual([0, 0, 400, 300]);
  highlight.dispose();
});

/** How long the frame is on the screen, as its dashes are measured. */
const frameLength = (gpu: WebGLRenderer) => {
  const [scene] = vi.mocked(gpu.render).mock.calls.at(-2) as unknown as [Scene];
  const { geometry } = scene.children[0] as Line2;
  const { data } = geometry.getAttribute('instanceDistanceStart') as InterleavedBufferAttribute;
  return data.array[data.array.length - 1];
};

it('keeps the dashes of the frame in pixels and the mask as fine as the screen', () => {
  const highlight = createHighlight();
  const gpu = renderer();
  highlight.set(new Mesh<BufferGeometry>(new BoxGeometry(200, 200, 10)));
  highlight.render(gpu, cameraAt(500));
  // Seen from above, 0.644 pixels a mm: a square of 200 mm with 16 pixels, rounded to 25 mm, of room on each side.
  expect(frameLength(gpu)).toBeCloseTo(4 * 250 * 0.6438, 0);
  const target = vi.mocked(gpu.setRenderTarget).mock.calls[0][0] as WebGLRenderTarget;
  expect([target.width, target.height]).toEqual([800, 600]);
  highlight.dispose();
});

it('measures a shape once, however often the object moves', () => {
  const highlight = createHighlight();
  const mesh = new Mesh<BufferGeometry>(new BoxGeometry(30, 30, 30));
  const measure = vi.spyOn(mesh.geometry, 'computeBoundingBox');
  highlight.set(mesh);
  mesh.position.set(10, 0, 0);
  highlight.set(mesh);
  expect(measure).toHaveBeenCalledTimes(1);
  highlight.dispose();
});
