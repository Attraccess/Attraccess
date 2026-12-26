// @vitest-environment jsdom
// The kept projects of a printer: what happens when one cannot be deleted or the list cannot be read.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrintersApiError } from '../api';
import { deleteRow, mount } from '../test-utils';
import { ProjectList } from './ProjectList';
import { deleteProject, fetchProjects, type ProjectSummary } from './slicerApi';

vi.mock('./slicerApi', async (original) => ({
  ...(await original<typeof import('./slicerApi')>()),
  deleteProject: vi.fn(),
  fetchProjects: vi.fn(),
}));

const bracket = { id: 5, name: 'bracket', lastUsedAt: '2026-01-02T10:00:00.000Z' } as ProjectSummary;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchProjects).mockResolvedValue([bracket]);
});
afterEach(cleanup);

it('says that a project was not deleted, and why', async () => {
  vi.mocked(deleteProject).mockRejectedValue(new PrintersApiError('It is being sliced.', 409, 'busy'));
  mount(<ProjectList printerId={3} />);
  await deleteRow('bracket');
  expect(await screen.findByText('The project was not deleted')).toBeTruthy();
  expect(screen.getByText('It is being sliced.')).toBeTruthy();
  expect(deleteProject).toHaveBeenCalledWith(3, 5);
});

it('takes a deleted project off the list', async () => {
  vi.mocked(deleteProject).mockResolvedValue(null as never);
  mount(<ProjectList printerId={3} />);
  await screen.findByText('bracket');
  vi.mocked(fetchProjects).mockResolvedValue([]);
  await deleteRow('bracket');
  await waitFor(() => expect(screen.queryByText('bracket')).toBeNull());
  expect(screen.queryByText('The project was not deleted')).toBeNull();
});

it('says when the list cannot be read, instead of that it is empty, and reads it again', async () => {
  vi.mocked(fetchProjects).mockRejectedValueOnce(new PrintersApiError('Not now.', 503));
  mount(<ProjectList printerId={3} />);
  expect(await screen.findByText('Not now.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /again|retry/i }));
  expect(await screen.findByText('bracket')).toBeTruthy();
  expect(screen.queryByText('Not now.')).toBeNull();
});

it('keeps the list through a failed refresh', async () => {
  const { client } = mount(<ProjectList printerId={3} />);
  await screen.findByText('bracket');
  vi.mocked(fetchProjects).mockRejectedValue(new PrintersApiError('Not now.', 503));
  await client.refetchQueries();
  expect(await screen.findByText('This may be out of date')).toBeTruthy();
  expect(screen.getByText('bracket')).toBeTruthy();
});
