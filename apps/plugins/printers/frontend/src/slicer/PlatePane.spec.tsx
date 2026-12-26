// @vitest-environment jsdom
// The layers of a finished slice beside the plate: fetched once, explained by spool, honest when cut short.
import { useRef, useState } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SlicerContext, SliceStats } from '../../../shared/slicer/types';
import { readToolpath, serializeToolpath } from '../../../backend/slicer/toolpath';
import { PrintersApiError } from '../api';
import { doneJob, slicerContext, slicerProject } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { PlatePane, type PlateSide } from './PlatePane';
import type { TakePicture } from './PlateView';
import { createLayerScene } from './scene/layerScene';
import type { PlateState } from './scene/plateScene';
import { fetchToolpath } from './slicerApi';

vi.mock('./scene/webgl', () => ({ hasWebGl: () => true, isWeakDevice: () => false }));
vi.mock('./scene/layerScene', () => ({ createLayerScene: vi.fn() }));
vi.mock('./PlateView', () => ({ PlateView: () => <div data-testid="plate" /> }));
vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  fetchToolpath: vi.fn(),
}));

const scene = { show: vi.fn(), upTo: vi.fn(), dispose: vi.fn() };
const gcode = [
  'M83',
  ';LAYER_CHANGE',
  ';Z:0.2',
  ';TYPE:Outer wall',
  'G1 X10 Y10',
  'G1 X20 Y10 E1',
  ';LAYER_CHANGE',
  ';Z:0.4',
  'G1 X20 Y20 E1',
].join('\n');
const sent = (truncated: boolean) =>
  Uint8Array.from(serializeToolpath({ ...readToolpath(Buffer.from(gcode)).toolpath, truncated })).buffer;

beforeEach(() => {
  vi.resetAllMocks();
  Element.prototype.getAnimations = () => [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.mocked(createLayerScene).mockReturnValue(scene as never);
  vi.mocked(fetchToolpath).mockResolvedValue(sent(false));
});
afterEach(cleanup);

function Pane({ filaments = [], slots = [] }: { filaments?: SliceStats['filaments']; slots?: SlicerContext['slots'] }) {
  const [side, setSide] = useState<PlateSide>('layers');
  const picture = useRef<TakePicture>(() => Promise.resolve(null));
  const stats = { ...(doneJob.stats as SliceStats), filaments };
  return (
    <PlatePane
      project={slicerProject}
      context={{ ...slicerContext, slots }}
      job={doneJob}
      result={stats}
      side={side}
      onSide={setSide}
      plate={{} as PlateState}
      events={{ onSelect: vi.fn(), onChange: vi.fn() }}
      picture={picture}
      isLoading={false}
      error={null}
    />
  );
}

it('loads the layers once, however often one looks at the model in between', async () => {
  mount(<Pane />);
  expect(await screen.findByText('Outer wall')).toBeTruthy();
  await waitFor(() => expect(scene.upTo).toHaveBeenLastCalledWith(1));
  fireEvent.click(screen.getByRole('tab', { name: 'Model' }));
  await waitFor(() => expect(screen.queryByText('Outer wall')).toBeNull());
  expect(scene.dispose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('tab', { name: 'Layers' }));
  expect(await screen.findByText('Outer wall')).toBeTruthy();
  expect(fetchToolpath).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/ends early/)).toBeNull();
});

it('says when the picture ends before the print does', async () => {
  vi.mocked(fetchToolpath).mockResolvedValue(sent(true));
  mount(<Pane />);
  expect(await screen.findByText(/This picture ends early/)).toBeTruthy();
});

it('tells two spools of one material apart by their slots', async () => {
  const slots = [
    { slot: 0, name: 'Slot 1', type: 'PLA', color: '#ffffff' },
    { slot: 1, name: 'Slot 2', type: 'PLA', color: '#000000' },
  ];
  const filaments = slots.map(({ slot, type, color }) => ({ slot, type, color, grams: 1 }));
  mount(<Pane slots={slots} filaments={filaments as never} />);
  expect(await screen.findByText('Slot 1 · PLA')).toBeTruthy();
  expect(screen.getByText('Slot 2 · PLA')).toBeTruthy();
  await waitFor(() => expect(scene.show).toHaveBeenCalledWith(expect.anything(), ['#ffffff', '#000000'], 'tool'));
});

it('says why there are no layers to see', async () => {
  vi.mocked(fetchToolpath).mockRejectedValue(new PrintersApiError('It is gone.', 404));
  mount(<Pane />);
  expect(await screen.findByText('It is gone.')).toBeTruthy();
});
