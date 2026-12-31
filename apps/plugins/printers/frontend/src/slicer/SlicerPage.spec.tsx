// @vitest-environment jsdom
// The page around the editor: which printer a file opens with, and an open file stays open and never older.
import { QueryClient } from '@tanstack/react-query';
import { act, within, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { OVERVIEW_KEY } from '../machine/ListRowStatus';
import { meshBytes, nozzleProfiles, slicerContext, slicerProject, toolField, stubLayout } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { projectKey, standingsKey } from './projectCache';
import {
  fetchFileOn,
  fetchHead,
  fetchJob,
  fetchLibrary,
  fetchMesh,
  fetchProfiles,
  fetchOverview,
  fetchSlicer,
  fetchStandings,
  saveFile,
  type PrinterStanding,
} from './slicerApi';
import { SlicerPage } from './SlicerPage';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  fetchFileOn: vi.fn(),
  fetchHead: vi.fn(),
  fetchJob: vi.fn(),
  fetchLibrary: vi.fn(),
  fetchMesh: vi.fn(),
  fetchProfiles: vi.fn(),
  fetchOverview: vi.fn(),
  fetchSlicer: vi.fn(),
  fetchStandings: vi.fn(),
  saveFile: vi.fn(),
}));

const printer: PrinterStanding = {
  id: 3,
  name: 'A1 mini',
  resourceId: 1,
  online: true,
  extensions: ['.gcode'],
  slices: true,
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
  state: 'ready',
};
const other: PrinterStanding = { ...printer, id: 4, name: 'Prusa MK4S', state: 'none' };
const head = {
  id: 5,
  name: 'bracket',
  isOwn: true,
  owner: null,
  meshes: slicerProject.meshes,
  objects: slicerProject.objects,
  printerId: 3,
};

beforeEach(() => {
  vi.resetAllMocks();
  stubLayout();
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchProfiles).mockResolvedValue(nozzleProfiles);
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(fetchHead).mockResolvedValue(head);
  vi.mocked(fetchStandings).mockResolvedValue([printer, other]);
  vi.mocked(fetchFileOn).mockResolvedValue(slicerProject);
  vi.mocked(fetchLibrary).mockResolvedValue([]);
  vi.mocked(fetchOverview).mockResolvedValue({
    userId: 7,
    offered: true,
    manager: false,
    printers: [printer],
    configured: true,
    available: true,
  });
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  vi.mocked(saveFile).mockImplementation(async (_file, _printer, patch) => ({ ...slicerProject, ...patch }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const open = (url = '/printer-slicer/5') =>
  mount(
    <Routes>
      {['/printer-slicer', '/printer-slicer/:fileId'].map((path) => (
        <Route key={path} path={path} element={<SlicerPage />} />
      ))}
    </Routes>,
    url,
  );
const position = () => toolField('Position X (mm)');
const moveTo = async (value: string) => {
  const input = await position();
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const contextKey = ['printers', 'slicer', 3];

it('opens a file with the printer last used for it', async () => {
  open();
  await position();
  expect(fetchFileOn).toHaveBeenCalledWith(5, 3);
});

it('opens it with the printer of the address', async () => {
  vi.mocked(fetchFileOn).mockResolvedValue({ ...slicerProject, printerId: 4 });
  open('/printer-slicer/5?printer=4');
  await position();
  expect(fetchFileOn).toHaveBeenCalledWith(5, 4);
});

it.each(['4000', 'abc'])('puts an address right that names a printer it cannot show: %s', async (named) => {
  const { router } = open(`/printer-slicer/5?printer=${named}`);
  await position();
  await waitFor(() => expect(router.state.location.search).toBe('?printer=3'));
  // Only a printer that could be meant is missed.
  expect(!!screen.queryByText(/The printer you asked for is not offered/)).toBe(named === '4000');
});

it('has a way back also where there is no file', async () => {
  open('/printer-slicer/abc?printer=3');
  expect(await screen.findByText(/This page does not exist/)).toBeTruthy();
  expect(document.querySelector('a[href="/printer-slicer?printer=3"], button[aria-label]')).toBeTruthy();
});

it('says whose file a manager looks at', async () => {
  vi.mocked(fetchHead).mockResolvedValue({ ...head, isOwn: false, owner: 'mia' });
  open();
  expect(await screen.findByText('This file belongs to mia.')).toBeTruthy();
});

it('asks for the printer when nothing says which', async () => {
  vi.mocked(fetchHead).mockResolvedValue({ ...head, printerId: null });
  const { router } = open();
  expect(await screen.findByText('Which printer?')).toBeTruthy();
  expect(fetchFileOn).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('option', { name: /Prusa MK4S/ }));
  await waitFor(() => expect(router.state.location.search).toBe('?printer=4'));
});

it('lists the files with where they stand on the printers', async () => {
  vi.mocked(fetchLibrary).mockResolvedValue([
    {
      kind: 'model',
      id: 5,
      name: 'phone stand',
      userId: 7,
      owner: null,
      lastUsedAt: '2026-01-02T10:00:00.000Z',
      colors: 2,
      printers: [
        { printerId: 3, name: 'A1 mini', state: 'ready' },
        { printerId: 4, name: 'Prusa MK4S', state: 'outdated' },
      ],
    },
  ]);
  open('/printer-slicer');
  // The table and the cards of a phone hold the same rows; the style sheet shows one of them.
  const table = within(await screen.findByRole('grid'));
  expect(await table.findByText('phone stand')).toBeTruthy();
  expect(table.getByText('3D model, 2 colours')).toBeTruthy();
  expect(table.getAllByText('A1 mini').length).toBeGreaterThan(0);
  expect(table.getByText('Prusa MK4S: slice again')).toBeTruthy();
  const cards = within(document.querySelector<HTMLElement>('[data-cy=printers-slicer-cards]') as HTMLElement);
  expect(cards.getByRole('link', { name: 'phone stand' }).getAttribute('href')).toBe('/printer-slicer/5');
});

it('keeps what it reads apart from the running prints of the resource list', async () => {
  const prints = [{ printerId: 3, resourceId: 1 }];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(OVERVIEW_KEY, prints);
  mount(<SlicerPage />, '/printer-slicer', client);
  expect(await screen.findByRole('button', { name: 'Upload file' })).toBeTruthy();
  await waitFor(() => expect(fetchOverview).toHaveBeenCalled());
  expect(client.getQueryData(OVERVIEW_KEY)).toBe(prints);
});

it.each([
  ['a failed refresh', () => Promise.reject(new TypeError('Failed to fetch')), 'This may be out of date'],
  ['a refusal', () => Promise.reject(new PrintersApiError('No.', 403, 'not_allowed')), 'This may be out of date'],
  ['slicing no longer offered', () => Promise.resolve(null), /not available for you/],
])('keeps the open editor through %s', async (_what, answer, notice) => {
  const { client } = open();
  await moveTo('70');
  vi.mocked(fetchSlicer).mockImplementation(answer);
  const editor = document.querySelector('[data-cy=printers-slicer-editor]');
  await act(() => client.refetchQueries({ queryKey: contextKey }));
  expect(await screen.findByText(notice)).toBeTruthy();
  expect(document.querySelector('[data-cy=printers-slicer-editor]')).toBe(editor);
  expect((await position()).value).toBe('70');

  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  await act(() => client.refetchQueries({ queryKey: contextKey }));
  await waitFor(() => expect(screen.queryByText(notice)).toBeNull());
  expect((await position()).value).toBe('70');
});

it('shows only the reason when the page cannot be read at all', async () => {
  vi.mocked(fetchSlicer).mockRejectedValue(new PrintersApiError('Not yours.', 403, 'not_allowed'));
  open();
  expect(await screen.findByText('Not yours.')).toBeTruthy();
  expect(fetchFileOn).not.toHaveBeenCalled();
});

it.each([
  [true, /You cannot slice for any printer/],
  [false, /No slicer is set up/],
])('says why a file cannot be opened when there is no printer for it (slicer set up: %s)', async (configured, text) => {
  vi.mocked(fetchStandings).mockResolvedValue([]);
  vi.mocked(fetchOverview).mockResolvedValue({
    userId: 7,
    offered: configured,
    manager: false,
    printers: [],
    configured,
    available: false,
  });
  open();
  expect(await screen.findByText(text)).toBeTruthy();
});

it('shows a file that is not there, or not the person’s, as a page that does not exist', async () => {
  const missing = new PrintersApiError('The file does not exist.', 404, 'project_missing');
  vi.mocked(fetchHead).mockRejectedValue(missing);
  vi.mocked(fetchStandings).mockRejectedValue(missing);
  open();
  expect(await screen.findByText(/This page does not exist/)).toBeTruthy();
});

it('takes over what was saved, so that nothing starts from the plate before', async () => {
  const { client } = open();
  await moveTo('70');
  await waitFor(() => expect(saveFile).toHaveBeenCalled());
  await waitFor(() => expect(client.getQueryData<ProjectView>(projectKey(5, 3))?.objects[0].x).toBe(70));
});

it('reads a file that is opened again only after its last change is saved', async () => {
  let saved: () => void = () => undefined;
  vi.mocked(saveFile).mockReturnValue(new Promise((resolve) => (saved = () => resolve(slicerProject))));
  const { router } = open();
  await moveTo('70');
  await act(() => router.navigate('/printer-slicer'));
  // The save takes long: the person is asked, and goes anyway.
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  await screen.findByRole('button', { name: 'Upload file' });
  expect(saveFile).toHaveBeenCalledTimes(1);
  await act(() => router.navigate('/printer-slicer/5'));
  expect(fetchFileOn).toHaveBeenCalledTimes(1);
  await act(async () => saved());
  await waitFor(() => expect(fetchFileOn).toHaveBeenCalledTimes(2));
  expect(await position()).toBeTruthy();
});

it('looks again for a slicer that is away', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(fetchSlicer).mockResolvedValue({ ...slicerContext, available: false });
  open();
  await screen.findByText(/not available right now/);
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  await act(() => vi.advanceTimersByTimeAsync(15_100));
  await waitFor(() => expect(screen.queryByText(/not available right now/)).toBeNull());
  await act(() => vi.advanceTimersByTimeAsync(40_000));
  expect(fetchSlicer).toHaveBeenCalledTimes(2);
});

it('keeps the open editor when its printer is no longer offered, until another one is chosen', async () => {
  const { client, router } = open();
  await moveTo('70');
  const editor = () => document.querySelector('[data-cy=printers-slicer-editor]');
  const before = editor();
  vi.mocked(fetchStandings).mockResolvedValue([other]);
  await act(() => client.refetchQueries({ queryKey: standingsKey(5) }));
  expect(editor()).toBe(before);
  expect((await position()).value).toBe('70');
  expect(fetchFileOn).toHaveBeenCalledTimes(1);
  vi.mocked(fetchFileOn).mockResolvedValue({ ...slicerProject, printerId: 4 });
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  fireEvent.click(await screen.findByRole('option', { name: /Prusa MK4S/ }));
  await waitFor(() => expect(router.state.location.search).toBe('?printer=4'));
  await waitFor(() => expect(fetchFileOn).toHaveBeenLastCalledWith(5, 4));
});

it('says that the file is new on the printer changed to, and puts the focus where that was done', async () => {
  // Nothing was kept of a printer yet: the first one is chosen here, too.
  vi.mocked(fetchHead).mockResolvedValue({ ...head, printerId: null });
  vi.mocked(fetchFileOn).mockImplementation(async (_file, printerId) => ({ ...slicerProject, printerId, isNew: true }));
  open();
  fireEvent.click(await screen.findByRole('option', { name: /A1 mini/ }));
  await position();
  const note = /Quality and strength stay the same/;
  expect(screen.queryByText(note)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  fireEvent.click(await screen.findByRole('option', { name: /Prusa MK4S/ }));
  expect(await screen.findByText(note)).toBeTruthy();
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Change'));
});

it('opens a file that fits no printer, so that it can be made smaller', async () => {
  vi.mocked(fetchHead).mockResolvedValue({ ...head, printerId: null });
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(500, 20));
  open();
  await waitFor(() => expect(screen.getAllByText('Model is too large')).toHaveLength(2));
  fireEvent.click(screen.getByRole('option', { name: /A1 mini/ }));
  await waitFor(() => expect(fetchFileOn).toHaveBeenCalledWith(5, 3));
});

it.each([0, 1_500])(
  'goes where the person is going, not to the printer chosen before (saved after %i ms)',
  async (ms) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let saved: () => void = () => undefined;
    vi.mocked(saveFile).mockReturnValue(new Promise((resolve) => (saved = () => resolve(slicerProject))));
    const { router } = open();
    await moveTo('70');
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(await screen.findByRole('option', { name: /Prusa MK4S/ }));
    await waitFor(() => expect(saveFile).toHaveBeenCalled());
    await act(() => router.navigate('/printer-slicer'));
    await act(() => vi.advanceTimersByTimeAsync(ms));
    await act(async () => saved());
    await waitFor(() => expect(router.state.location.pathname).toBe('/printer-slicer'));
    expect(fetchFileOn).not.toHaveBeenCalledWith(5, 4);
  },
);

it('waits for the new list when the kept one does not know the printer of the address yet', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(standingsKey(5), [printer]);
  const answer = new Promise<void>((resolve) => setTimeout(resolve, 100));
  vi.mocked(fetchStandings).mockImplementation(() => answer.then(() => [printer, other]));
  vi.mocked(fetchFileOn).mockResolvedValue({ ...slicerProject, printerId: 4 });
  mount(
    <Routes>
      <Route path="/printer-slicer/:fileId" element={<SlicerPage />} />
    </Routes>,
    '/printer-slicer/5?printer=4',
    client,
  );
  await position();
  expect(vi.mocked(fetchFileOn).mock.calls).toEqual([[5, 4]]);
});
