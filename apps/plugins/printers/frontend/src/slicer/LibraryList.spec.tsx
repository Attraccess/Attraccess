// @vitest-environment jsdom
// The file list when there is less to do with the files: no slicer, no printer, none chosen, or no answer.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryEntry, SlicerOverview, SlicerPrinter } from '../../../shared/slicer/types';
import { PrintersApiError, refusalOf } from '../api';
import { mount } from '../test-utils';
import { LibraryList } from './LibraryList';
import { deleteModel, fetchLibrary, fetchOverview } from './slicerApi';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  deleteModel: vi.fn(),
  fetchLibrary: vi.fn(),
  fetchOverview: vi.fn(),
}));

const printer: SlicerPrinter = {
  id: 3,
  name: 'A1 mini',
  resourceId: 1,
  online: true,
  extensions: ['.gcode'],
  slices: true,
  volume: null,
};
const entry = { userId: 7, owner: null, lastUsedAt: '2026-01-02T10:00:00.000Z', colors: 0, printers: [] };
const model: LibraryEntry = { ...entry, kind: 'model', id: 5, name: 'stand' };
const sliced: LibraryEntry = { ...entry, kind: 'sliced', id: 6, name: 'gear.gcode', unassigned: true };
const overview: SlicerOverview = {
  userId: 7,
  offered: true,
  manager: false,
  printers: [printer],
  configured: true,
  available: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchOverview).mockResolvedValue(overview);
  vi.mocked(fetchLibrary).mockResolvedValue([model, sliced]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const open = () => mount(<LibraryList printerId={null} from={null} />, '/printer-slicer');
const table = async () => {
  const grid = within(await screen.findByRole('grid'));
  await grid.findByText('stand');
  return grid;
};

it('says of a file without a printer chosen that none is chosen', async () => {
  open();
  const grid = await table();
  expect(grid.getByText('Not sliced yet')).toBeTruthy();
  expect(grid.getByText('No printer chosen yet')).toBeTruthy();
});

it('offers no upload and no choice of printers to who has no printer', async () => {
  vi.mocked(fetchOverview).mockResolvedValue({ ...overview, printers: [] });
  open();
  const grid = await table();
  expect(grid.getAllByText('No printer available')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Upload file' })).toBeNull();
  fireEvent.click(grid.getByRole('button', { name: /gear\.gcode/ }));
  expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'Printers' })).toBeNull();
});

it.each([
  [false, 0],
  [true, 1],
])('says that no slicer is set up, with the way to the settings for a manager (%s)', async (manager, links) => {
  vi.mocked(fetchOverview).mockResolvedValue({
    ...overview,
    manager,
    offered: false,
    configured: false,
    available: false,
    printers: [{ ...printer, slices: false }],
  });
  open();
  expect(await screen.findByText('No slicer is set up, so no models can be sliced.')).toBeTruthy();
  expect(screen.queryAllByRole('link', { name: 'Open Settings' })).toHaveLength(links);
  expect(screen.queryByText(/No printer is set up/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Upload file' })).toBeNull();
});

it('shows why the page cannot be read, with a retry and without calling it empty', async () => {
  vi.mocked(fetchOverview).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  open();
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText(/No files yet/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await table()).toBeTruthy();
});

it('does not pass on the untranslated words of a fault of the server', async () => {
  const fault = await refusalOf(new Response('{"statusCode":500,"message":"Internal server error"}', { status: 500 }));
  expect(fault).toBeInstanceOf(PrintersApiError);
  expect(fault.text?.de).toBe('Die Anfrage ist fehlgeschlagen (HTTP 500).');
});

it('names the printers that need the person first, so that the number stands for the harmless ones', async () => {
  const on = (printerId: number, name: string, state: LibraryEntry['printers'][number]['state']) => ({
    printerId,
    name,
    state,
  });
  vi.mocked(fetchLibrary).mockResolvedValue([
    {
      ...model,
      printers: [
        on(1, 'one', 'ready'),
        on(2, 'two', 'ready'),
        on(3, 'three', 'ready'),
        on(4, 'four', 'outdated'),
        on(5, 'five', 'failed'),
      ],
    },
  ]);
  open();
  const grid = await table();
  const chips = grid.getAllByRole('listitem').map((item) => item.textContent);
  expect(chips).toEqual(['five: failed', 'four: slice again', 'Ready to print: one', '+2']);
});

it('sorts the cards of a phone, which have no column to click', async () => {
  vi.mocked(fetchLibrary).mockResolvedValue([sliced, model]);
  open();
  await table();
  const cards = () =>
    within(document.querySelector('[data-cy=printers-slicer-cards]') as HTMLElement)
      .getAllByRole('listitem')
      .map((item) => item.textContent?.match(/stand|gear\.gcode/)?.[0]);
  expect(cards()).toEqual(['gear.gcode', 'stand']);
  fireEvent.click(screen.getByRole('button', { name: /Sort by/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Name, Z to A' }));
  await waitFor(() => expect(cards()).toEqual(['stand', 'gear.gcode']));
});

/** Deletes the model through the menu of its row. */
const remove = async () => {
  fireEvent.click((await table()).getByRole('button', { name: /stand/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
};

it('says why a file was not deleted, and takes a deleted one off the list', async () => {
  vi.mocked(fetchLibrary).mockResolvedValue([model]);
  vi.mocked(deleteModel).mockRejectedValueOnce(new PrintersApiError('Not now.', 409));
  open();
  await table();
  await remove();
  expect(await screen.findByText('Not now.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(screen.getAllByText('stand').length).toBeGreaterThan(0);
  vi.mocked(deleteModel).mockImplementation(async () => {
    vi.mocked(fetchLibrary).mockResolvedValue([]);
    return undefined as never;
  });
  await remove();
  await waitFor(() => expect(screen.queryByText('stand')).toBeNull());
  expect(deleteModel).toHaveBeenLastCalledWith(5);
});

it('keeps the list through a failed refresh', async () => {
  const { client } = open();
  await table();
  vi.mocked(fetchLibrary).mockRejectedValue(new TypeError('Failed to fetch'));
  vi.mocked(fetchOverview).mockRejectedValue(new TypeError('Failed to fetch'));
  await act(() => client.refetchQueries());
  expect(await screen.findByText('This may be out of date')).toBeTruthy();
  expect(await table()).toBeTruthy();
});

it('looks again for a slicer that is away', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(fetchOverview).mockResolvedValueOnce({ ...overview, available: false });
  open();
  expect(await screen.findByText(/not available right now/)).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(15_100));
  await waitFor(() => expect(screen.queryByText(/not available right now/)).toBeNull());
});

it('asks for no 3D model where only sliced files can be kept', async () => {
  vi.mocked(fetchLibrary).mockResolvedValue([]);
  vi.mocked(fetchOverview).mockResolvedValue({ ...overview, printers: [{ ...printer, slices: false }] });
  open();
  expect((await screen.findAllByText('No files yet.')).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Upload a 3D model/)).toBeNull();
});
