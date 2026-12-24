import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CompanionSettingsPage } from './index';
import { failedQuery, retryingQuery } from '../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  devices: [] as {
    id: number;
    name: string;
    appVersion?: string;
    autoLogoffSeconds?: number;
    lastConnection: string;
  }[],
  details: {} as Record<number, { connected?: boolean; appVersion?: string }>,
  manifest: undefined as
    undefined | { version: string; platforms: { platform: string; arch: string; filename: string }[] },
  loading: false,
  failure: undefined as object | undefined,
  manifestLoading: false,
  rename: vi.fn(),
  remove: vi.fn(),
  askFlows: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  renameOptions: {} as { onSuccess: () => void; onError: () => void },
  deleteOptions: {} as { onSuccess: () => void; onError: () => void },
}));
vi.mock('@attraccess/react-query-client', () => ({
  UseListCompanionDevicesKeyFn: () => ['devices'],
  useListCompanionDevices: () => state.failure ?? { data: state.devices, isLoading: state.loading },
  useGetCompanionVersions: () => ({ data: state.manifest, isLoading: state.manifestLoading }),
  useGetCompanionDevice: ({ path: { id } }: { path: { id: number } }) => ({ data: state.details[id] }),
  useRenameCompanionDevice: (_mutationKey: unknown, options: typeof state.renameOptions) => {
    state.renameOptions = options;
    return { mutate: state.rename };
  },
  useDevicesGetFlows: (options: { path: object }) => {
    state.askFlows(options.path);
    return {
      data: { flows: [{ id: 5, name: 'Lock up', enabled: true, resourceId: 2, resourceName: 'Laser' }] },
      isFetching: false,
      isError: false,
    };
  },
  useDeleteCompanionDevice: (_mutationKey: unknown, options: typeof state.deleteOptions) => {
    state.deleteOptions = options;
    return { mutateAsync: state.remove };
  },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key }),
    useDateTimeFormatter: () => (date: string) => date,
    I18nTransComponent: ({ values }: { values: { name: string } }) => <span>Delete {values.name}</span>,
  }))()),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('../../../api', () => ({ getBaseUrl: () => 'https://api.example.test' }));
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    devices: [],
    details: {},
    manifest: undefined,
    loading: false,
    manifestLoading: false,
    failure: undefined,
  });
});
afterEach(cleanup);
function page() {
  return (
    <MemoryRouter>
      <CompanionSettingsPage />
    </MemoryRouter>
  );
}
function show() {
  return render(page());
}
it('shows an empty download state and setup instructions after loading', () => {
  state.loading = true;
  state.manifestLoading = true;
  const view = show();
  expect(screen.queryByText('download.noBinaries')).toBeNull();
  view.unmount();
  state.loading = false;
  state.manifestLoading = false;
  show();
  expect(screen.getByText('download.noBinaries')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /setup.steps.download.title/ }));
  expect(screen.getByText('setup.steps.download.description')).toBeTruthy();
});
it('labels all supported platforms and points downloads at the API endpoint', () => {
  state.manifest = {
    version: '2.0.0',
    platforms: [
      ['win32', 'x64'],
      ['darwin', 'arm64'],
      ['darwin', 'x64'],
      ['linux', 'arm64'],
      ['linux', 'x64'],
      ['custom', 'riscv'],
    ].map(([platform, arch]) => ({ platform, arch, filename: `${platform}-${arch}.bin` })),
  };
  show();
  const expected = [
    ['download.platforms.windows-x64', 'win32/x64'],
    ['download.platforms.macos-arm64', 'darwin/arm64'],
    ['download.platforms.macos-x64', 'darwin/x64'],
    ['download.platforms.linux-arm64', 'linux/arm64'],
    ['download.platforms.linux-x64', 'linux/x64'],
    ['custom riscv', 'custom/riscv'],
  ];
  // Each label must sit on the card whose link downloads that platform, so swapped macOS labels fail.
  for (const [label, path] of expected)
    expect(screen.getByText(label).parentElement?.querySelector('a')).toHaveAttribute(
      'href',
      `https://api.example.test/api/companion/download/${path}`,
    );
  const downloads = screen.getAllByRole('link');
  expect(downloads).toHaveLength(6);
  expect(downloads[0]).toHaveAttribute('download', 'win32-x64.bin');
});
it('shows live connection/version status, edits name and automatic sign-out and refreshes the list', async () => {
  state.devices = [
    { id: 1, name: 'Workshop PC', appVersion: '1.0.0', autoLogoffSeconds: 30, lastConnection: 'Yesterday' },
    { id: 2, name: 'Offline PC', lastConnection: 'Last week' },
  ];
  state.details = { 1: { connected: true, appVersion: '1.1.0' } };
  state.manifest = { version: '2.0.0', platforms: [] };
  show();
  expect(screen.getByText('devices.status.online')).toBeTruthy();
  expect(screen.getByText('devices.status.offline')).toBeTruthy();
  expect(screen.getByText('updateAvailable')).toBeTruthy();
  const row = screen.getByText('Workshop PC').closest('tr');
  expect(row).toBeTruthy();
  await userEvent.click(within(row as HTMLTableRowElement).getByRole('button', { name: 'Actions for Workshop PC' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'devices.actions.edit' }));
  const input = await screen.findByRole('textbox', { name: 'devices.edit.name' });
  expect(input).toHaveValue('Workshop PC');
  fireEvent.change(input, { target: { value: '  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'devices.edit.save' }));
  expect(state.rename).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '  Tool PC  ' } });
  const seconds = screen.getByRole('textbox', { name: 'devices.edit.autoLogoff' });
  expect(seconds).toHaveValue('30');
  // A value outside 10 to 3600 is refused with a reason, not silently replaced, also right after typing.
  await userEvent.clear(seconds);
  await userEvent.type(seconds, '5');
  await userEvent.click(screen.getByRole('button', { name: 'devices.edit.save' }));
  expect(seconds).toHaveValue('5');
  expect(screen.getByText('devices.edit.autoLogoffError')).toBeTruthy();
  expect(state.rename).not.toHaveBeenCalled();
  await userEvent.clear(seconds);
  // Enter saves from the time too, with the value just typed.
  await userEvent.type(seconds, '5{Enter}');
  expect(state.rename).not.toHaveBeenCalled();
  await userEvent.clear(seconds);
  await userEvent.type(seconds, '90{Enter}');
  expect(state.rename).toHaveBeenCalledExactlyOnceWith({
    path: { id: 1 },
    body: { name: 'Tool PC', autoLogoffSeconds: 90 },
  });
  act(() => state.renameOptions.onError());
  expect(state.error).toHaveBeenCalledWith({ title: 'devices.edit.error' });
  act(() => state.renameOptions.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['devices'] });
  expect(state.success).toHaveBeenCalledWith({ title: 'devices.edit.success' });
});
it('confirms removal, reports failures and ignores invalid version strings', async () => {
  state.devices = [{ id: 3, name: 'Old PC', appVersion: 'dev', lastConnection: 'Today' }];
  state.manifest = { version: '2.0.0', platforms: [] };
  show();
  expect(screen.queryByText('updateAvailable')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Actions for Old PC' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'devices.actions.delete' }));
  expect(within(await screen.findByRole('alertdialog')).getByText('Delete Old PC')).toBeTruthy();
  expect(state.askFlows).toHaveBeenCalledWith({ provider: 'companion', deviceId: '3' });
  expect(screen.getByRole('link', { name: 'Lock up (Laser)' })).toHaveAttribute('href', '/resources/2/flows/5');
  await userEvent.click(screen.getByRole('button', { name: 'deleteConfirm.confirm' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { id: 3 } });
  act(() => state.deleteOptions.onError());
  expect(state.error).toHaveBeenCalledWith({ title: 'devices.delete.error' });
  act(() => state.deleteOptions.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['devices'] });
  expect(state.success).toHaveBeenCalledWith({ title: 'devices.delete.success' });
});

it('shows that the devices could not be loaded, with a retry', () => {
  const failure = failedQuery();
  state.failure = failure;
  show();
  expect(screen.getByText('Could not load the entries')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
});

it('keeps the loaded list, also an empty one, and warns when a refresh failed', () => {
  state.failure = failedQuery({ data: [] });
  show();
  expect(screen.getByRole('alert').textContent).toContain('refreshError');
  expect(screen.queryByText('Could not load the entries')).toBeNull();
});

it('keeps the error while a retry or poll runs', () => {
  state.failure = failedQuery();
  const view = show();
  state.failure = retryingQuery();
  view.rerender(page());
  expect(screen.getByText('Could not load the entries')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' })).toHaveAttribute('data-pending', 'true');
});
