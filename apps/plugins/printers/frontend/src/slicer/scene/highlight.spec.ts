// What the selection is drawn with, against a stand-in for the GPU.
import { BoxGeometry, Mesh, PerspectiveCamera, Vector2, type BufferGeometry, type WebGLRenderer } from 'three';
import { expect, it, vi } from 'vitest';
import { createHighlight } from './highlight';

const renderer = () =>
  ({
    autoClear: true,
    getSize: (size: Vector2) => size.set(400, 300),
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
