// @vitest-environment jsdom
// The page around the editor: an open project stays open, and is never opened with an older plate.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectView } from '../../../shared/slicer/types';
import { PrintersApiError } from '../api';
import { meshBytes, slicerContext, slicerProject } from '../slicer.test-utils';
import { mount } from '../test-utils';
import { projectKey } from './projectCache';
import { fetchJob, fetchMesh, fetchProject, fetchProjects, fetchSlicer, saveProject } from './slicerApi';
import { SlicerPage } from './SlicerPage';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  fetchJob: vi.fn(),
  fetchMesh: vi.fn(),
  fetchProject: vi.fn(),
  fetchProjects: vi.fn(),
  fetchSlicer: vi.fn(),
  saveProject: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchMesh).mockImplementation(async () => meshBytes(20, 20));
  vi.mocked(fetchJob).mockResolvedValue(null);
  vi.mocked(fetchProject).mockResolvedValue(slicerProject);
  vi.mocked(fetchProjects).mockResolvedValue([]);
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  vi.mocked(saveProject).mockImplementation(async (_printer, _id, patch) => ({ ...slicerProject, ...patch }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const open = (url = '/printer-slicer/3/5') =>
  mount(
    <Routes>
      {['/printer-slicer/:printerId', '/printer-slicer/:printerId/:projectId'].map((path) => (
        <Route key={path} path={path} element={<SlicerPage />} />
      ))}
    </Routes>,
    url,
  );
const position = () => screen.findByRole('textbox', { name: 'Position X (mm)' }) as Promise<HTMLInputElement>;
const moveTo = async (value: string) => {
  const input = await position();
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const contextKey = ['printers', 'slicer', 3];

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
  expect(fetchProject).not.toHaveBeenCalled();
});

it('takes over what was saved, so that nothing starts from the plate before', async () => {
  const { client } = open();
  await moveTo('70');
  await waitFor(() => expect(saveProject).toHaveBeenCalled());
  await waitFor(() => expect(client.getQueryData<ProjectView>(projectKey(3, 5))?.objects[0].x).toBe(70));
});

it('reads a project that is opened again only after its last change is saved', async () => {
  let saved: () => void = () => undefined;
  vi.mocked(saveProject).mockReturnValue(new Promise((resolve) => (saved = () => resolve(slicerProject))));
  const { router } = open();
  await moveTo('70');
  await act(() => router.navigate('/printer-slicer/3'));
  await screen.findByRole('button', { name: 'New from model' });
  expect(saveProject).toHaveBeenCalledTimes(1);
  await act(() => router.navigate('/printer-slicer/3/5'));
  expect(fetchProject).toHaveBeenCalledTimes(1);
  await act(async () => saved());
  await waitFor(() => expect(fetchProject).toHaveBeenCalledTimes(2));
  expect(await position()).toBeTruthy();
});

it('looks again for a slicer that is away', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(fetchSlicer).mockResolvedValue({ ...slicerContext, available: false });
  open();
  await screen.findByText(/not available at the moment/);
  vi.mocked(fetchSlicer).mockResolvedValue(slicerContext);
  await act(() => vi.advanceTimersByTimeAsync(15_100));
  await waitFor(() => expect(screen.queryByText(/not available at the moment/)).toBeNull());
  await act(() => vi.advanceTimersByTimeAsync(40_000));
  expect(fetchSlicer).toHaveBeenCalledTimes(2);
});
