// @vitest-environment jsdom
// The plate where the browser promises 3D and then cannot show it.
import { createRef } from 'react';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { slicerContext } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { PlateView, type TakePicture } from './PlateView';

vi.mock('./scene/webgl', () => ({ hasWebGl: () => true }));
vi.mock('./scene/plateScene', () => ({
  createPlateScene: () => {
    throw new Error('Error creating WebGL context.');
  },
}));

afterEach(cleanup);

it('says so instead of leaving the place empty', async () => {
  const state = { objects: [], meshes: new Map(), colors: () => [], marked: new Set(), selected: null, layFlat: false };
  mount(
    <PlateView
      volume={slicerContext.volume}
      state={state as never}
      events={{ onSelect: vi.fn(), onChange: vi.fn() }}
      picture={createRef<TakePicture>()}
    />,
  );
  expect(await screen.findByText(/cannot show 3D/)).toBeTruthy();
});
