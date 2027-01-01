// @vitest-environment jsdom
// The 3D views where the browser promises 3D and then cannot show it, or what draws it cannot be loaded.
import { createRef } from 'react';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { canvasRoom, slicerNozzle } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { LayerView } from './LayerView';
import { PlateView, type TakePicture } from './PlateView';

const { fails } = vi.hoisted(() => ({ fails: { load: false } }));
vi.mock('./scene/webgl', () => ({ hasWebGl: () => true }));
const scene = () => {
  throw new Error('Error creating WebGL context.');
};
vi.mock('./scene/plateScene', () => ({
  get createPlateScene() {
    if (fails.load) throw new TypeError('Failed to fetch dynamically imported module');
    return scene;
  },
}));
vi.mock('./scene/layerScene', () => ({ createLayerScene: () => scene() }));

afterEach(() => {
  cleanup();
  fails.load = false;
});

const plate = () => {
  const state = { objects: [], meshes: new Map(), colors: () => [], marked: new Set(), selected: null, tool: null };
  return (
    <PlateView
      volume={slicerNozzle.volume}
      state={state as never}
      insets={canvasRoom.insets}
      events={{ onSelect: vi.fn(), onChange: vi.fn(), onTurn: vi.fn(), onSize: vi.fn() }}
      picture={createRef<TakePicture>()}
    />
  );
};
const path = {
  layers: [{ z: 0.2, start: 0, count: 0 }],
  features: [],
  lines: new Float32Array(),
  feature: new Uint8Array(),
  tool: new Uint8Array(),
  width: new Uint8Array(),
  height: new Uint8Array(),
  truncated: false,
};
const layers = () => (
  <LayerView
    path={path}
    error={null}
    onRetry={vi.fn()}
    volume={slicerNozzle.volume}
    filaments={[]}
    slots={[]}
    room={canvasRoom}
  />
);

it.each([
  ['the plate', plate],
  ['the layers', layers],
])('says so in place of %s', async (_name, view) => {
  mount(view());
  expect(await screen.findByText(/cannot show 3D/)).toBeTruthy();
});

it('does not blame the browser when the connection is gone', async () => {
  fails.load = true;
  mount(plate());
  expect(await screen.findByText(/reach/)).toBeTruthy();
  expect(screen.queryByText(/cannot show 3D/)).toBeNull();
});
