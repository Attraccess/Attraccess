import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddCompanionDevice } from './AddCompanionDevice';

const ApiError = vi.hoisted(
  () =>
    class extends Error {
      constructor(readonly status: number) {
        super();
      }
    },
);
const state = vi.hoisted(() => ({
  pcs: { data: undefined, isFetchedAfterMount: false, isError: false } as object,
  manifest: undefined as object | undefined,
  manifestError: null as Error | null,
  isManifestLoading: false,
  retry: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', () => ({
  ApiError,
  useListCompanionDevices: () => state.pcs,
  useGetCompanionVersions: () => ({
    data: state.manifest,
    isLoading: state.isManifestLoading,
    isFetching: state.isManifestLoading,
    error: state.manifestError,
    refetch: state.retry,
  }),
}));
vi.mock('../../../api/index', () => ({ getBaseUrl: () => 'https://api.example.test' }));

const pc = (id: number, name: string) => ({ id, name, firstConnection: '2026-12-25T10:00:00Z' });
const loaded = (...data: object[]) => ({ data, isFetchedAfterMount: true, isError: false });
const onAdded = vi.fn();
const onCancel = vi.fn();
const page = () => <AddCompanionDevice onAdded={onAdded} onCancel={onCancel} />;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    pcs: loaded(),
    manifest: undefined,
    manifestError: null,
    isManifestLoading: false,
  });
});
afterEach(cleanup);

it('says that there is no download only once that is known, and explains the setup', async () => {
  state.isManifestLoading = true;
  const view = render(page());
  expect(screen.queryByText(/No download available/)).toBeNull();
  state.isManifestLoading = false;
  state.manifestError = new ApiError(404);
  view.rerender(page());
  expect(screen.getByText(/No download available/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Automatic registration/ }));
  expect(screen.getByText(/appears under “New PCs and iPads” on this page/)).toBeInTheDocument();
});

it('does not claim that there is no download when the server failed to answer, and tries again', async () => {
  state.manifestError = new ApiError(500);
  const view = render(page());
  expect(screen.getByRole('alert')).toHaveTextContent('The downloads could not be loaded');
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(state.retry).toHaveBeenCalledOnce();
  // As the query does: a new attempt has no error yet.
  Object.assign(state, { manifestError: null, isManifestLoading: true });
  view.rerender(page());
  expect(screen.getByRole('alert')).toHaveTextContent('The downloads could not be loaded');
  Object.assign(state, {
    manifest: { version: '2.0.0', platforms: [{ platform: 'linux', arch: 'x64' }] },
    isManifestLoading: false,
  });
  view.rerender(page());
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/No download available/)).toBeNull();
});

it('labels all supported platforms and points downloads at the API endpoint', () => {
  const platforms = [
    ['win32', 'x64', 'Windows x64'],
    ['darwin', 'arm64', 'macOS (Apple Silicon)'],
    ['darwin', 'x64', 'macOS (Intel)'],
    ['linux', 'arm64', 'Linux arm64'],
    ['linux', 'x64', 'Linux x64'],
    ['custom', 'riscv', 'custom riscv'],
  ];
  state.manifest = {
    version: '2.0.0',
    platforms: platforms.map(([platform, arch]) => ({ platform, arch, filename: `${platform}-${arch}.bin` })),
  };
  render(page());
  expect(screen.getByText('Version 2.0.0')).toBeInTheDocument();
  // Each label must sit on the card whose link downloads that platform, so swapped macOS labels fail.
  for (const [platform, arch, label] of platforms)
    expect(screen.getByText(label).parentElement?.querySelector('a')).toHaveAttribute(
      'href',
      `https://api.example.test/api/companion/download/${platform}/${arch}`,
    );
  expect(screen.getAllByRole('link')[0]).toHaveAttribute('download', 'win32-x64.bin');
});

it('shows only PCs that registered since it was opened, and opens the chosen one', async () => {
  // A cached list is older than the page: a PC that is missing in it is not new.
  state.pcs = { data: [pc(1, 'Old')], isFetchedAfterMount: false, isError: false };
  const view = render(page());
  state.pcs = loaded(pc(1, 'Old'), pc(4, 'Older than the page'));
  view.rerender(page());
  expect(screen.getByRole('status')).toHaveTextContent('Waiting for a new PC or iPad');

  state.pcs = loaded(pc(5, 'aB3x'), pc(1, 'Old'), pc(6, 'Zq_9'), pc(4, 'Older than the page'));
  view.rerender(page());
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    expect.stringContaining('Zq_9'),
    expect.stringContaining('aB3x'),
  ]);
  expect(screen.getByRole('status')).toHaveTextContent('2 new devices');
  // Several may register: nothing opens by itself.
  expect(onAdded).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('option', { name: /aB3x/ }));
  expect(onAdded).toHaveBeenCalledExactlyOnceWith('5');
});

it('shows the first PC of an installation', () => {
  const view = render(page());
  state.pcs = loaded(pc(1, 'aB3x'));
  view.rerender(page());
  expect(screen.getByRole('option', { name: /aB3x/ })).toBeInTheDocument();
});

it('explains the way of an iPad, which has no download, and names a new iPad as one', () => {
  render(page());
  expect(screen.getByRole('link', { name: /How to set up an iPad/ })).toHaveAttribute(
    'href',
    '/docs/#/en/devices/companion-ipad',
  );
  cleanup();
  const view = render(page());
  state.pcs = loaded({ ...pc(1, 'aB3x'), platform: 'ipados' }, { ...pc(2, 'Zq_9'), platform: 'win32' });
  view.rerender(page());
  expect(screen.getByRole('option', { name: /aB3x/ })).toHaveTextContent('iPad, registered at');
  expect(screen.getByRole('option', { name: /Zq_9/ })).toHaveTextContent('Registered at');
});

it('keeps the found PCs and says so when they cannot be checked, and can be left', async () => {
  const view = render(page());
  state.pcs = { ...loaded(pc(1, 'aB3x')), isError: true };
  view.rerender(page());
  expect(screen.getByRole('alert')).toHaveTextContent(/New PCs and iPads cannot be checked/);
  expect(screen.getByRole('option', { name: /aB3x/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledOnce();
});
