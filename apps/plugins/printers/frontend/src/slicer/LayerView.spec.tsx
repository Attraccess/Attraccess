// @vitest-environment jsdom
// The layers of a finished slice: fetched once, explained by spool, honest when cut short.
import { useState } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readToolpath, serializeToolpath } from '../../../backend/slicer/toolpath';
import { PrintersApiError } from '../api';
import { canvasRoom, slicerNozzle, stubLayout } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { LayerView } from './LayerView';
import { createLayerScene } from './scene/layerScene';
import { fetchToolpath } from './slicerApi';
import { useToolpath } from './useToolpath';

vi.mock('./scene/webgl', () => ({ hasWebGl: () => true, isWeakDevice: () => false }));
vi.mock('./scene/layerScene', () => ({ createLayerScene: vi.fn() }));
vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  fetchToolpath: vi.fn(),
}));

const scene = { paint: vi.fn(), setInsets: vi.fn(), upTo: vi.fn(), dispose: vi.fn() };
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
  stubLayout();
  vi.mocked(createLayerScene).mockReturnValue(scene as never);
  vi.mocked(fetchToolpath).mockResolvedValue(sent(false));
});
afterEach(cleanup);

type Shown = Partial<Pick<Parameters<typeof LayerView>[0], 'filaments' | 'slots' | 'room'>>;

function Layers({ filaments = [], slots = [], room = canvasRoom }: Shown) {
  const [isShown, setShown] = useState(true);
  const path = useToolpath(3, 5, 1, isShown);
  return (
    <>
      <button onClick={() => setShown((value) => !value)}>toggle</button>
      {isShown && (
        <LayerView
          path={path.data}
          error={path.error}
          onRetry={() => void path.refetch()}
          volume={slicerNozzle.volume}
          filaments={filaments}
          slots={slots}
          room={room}
        />
      )}
    </>
  );
}

it('loads the layers once, however often one looks at the model in between', async () => {
  mount(<Layers />);
  expect(await screen.findByText('Outer wall')).toBeTruthy();
  await waitFor(() => expect(scene.upTo).toHaveBeenLastCalledWith(1));
  fireEvent.click(screen.getByText('toggle'));
  await waitFor(() => expect(screen.queryByText('Outer wall')).toBeNull());
  expect(scene.dispose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('toggle'));
  expect(await screen.findByText('Outer wall')).toBeTruthy();
  expect(fetchToolpath).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/ends early/)).toBeNull();
});

it('says when the picture ends before the print does', async () => {
  vi.mocked(fetchToolpath).mockResolvedValue(sent(true));
  mount(<Layers />);
  expect(await screen.findByText(/This picture ends early/)).toBeTruthy();
});

it('tells two spools of one material apart by their slots', async () => {
  const slots = [
    { slot: 0, name: 'Slot 1', type: 'PLA', color: '#ffffff' },
    { slot: 1, name: 'Slot 2', type: 'PLA', color: '#000000' },
  ];
  const filaments = slots.map(({ slot, type, color }) => ({ slot, type, color, grams: 1 }));
  mount(<Layers slots={slots} filaments={filaments as never} />);
  expect(await screen.findByText('Slot 1 · PLA')).toBeTruthy();
  expect(screen.getByText('Slot 2 · PLA')).toBeTruthy();
  await waitFor(() => expect(scene.paint).toHaveBeenLastCalledWith('tool', ['#ffffff', '#000000'], new Set()));
});

it('says that there are no layers to see, and that the print is fine', async () => {
  vi.mocked(fetchToolpath).mockRejectedValue(new PrintersApiError('It is gone.', 404));
  mount(<Layers />);
  expect(await screen.findByText('The preview cannot be shown. This does not affect the print.')).toBeTruthy();
});

it('hides a kind of line and shows it again, and says which are hidden', async () => {
  mount(<Layers />);
  await screen.findByText('Outer wall');
  await waitFor(() => expect(scene.paint).toHaveBeenLastCalledWith('feature', expect.anything(), new Set()));
  fireEvent.click(screen.getByRole('button', { name: /Outer wall/ }));
  await waitFor(() => expect(vi.mocked(scene.paint).mock.lastCall?.[2].size).toBe(1));
  fireEvent.click(screen.getByRole('button', { name: /Outer wall/ }));
  await waitFor(() => expect(vi.mocked(scene.paint).mock.lastCall?.[2].size).toBe(0));
});

it('goes through the layers with the keyboard and tells number and height', async () => {
  mount(<Layers />);
  const slider = await screen.findByRole('slider');
  await waitFor(() => expect(scene.upTo).toHaveBeenLastCalledWith(1));
  fireEvent.change(slider, { target: { value: '1' } });
  await waitFor(() => expect(scene.upTo).toHaveBeenLastCalledWith(0));
  expect(screen.getByText('Layer 1 · 0.2 mm').tagName).toBe('OUTPUT');
});

it('keeps the legend closed on a phone until it is asked for', async () => {
  mount(<Layers room={{ ...canvasRoom, isSheet: true }} />);
  const open = await screen.findByRole('button', { name: 'Line type' });
  await waitFor(() => expect(scene.paint).toHaveBeenCalled());
  expect(screen.queryByText('Outer wall')).toBeNull();
  fireEvent.click(open);
  expect(screen.getByText('Outer wall')).toBeTruthy();
});
