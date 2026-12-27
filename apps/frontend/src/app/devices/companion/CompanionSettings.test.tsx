import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CompanionSettings } from './CompanionSettings';

const state = vi.hoisted(() => ({
  pc: {} as object | undefined,
  isError: false,
  isSaving: false,
  latest: undefined as string | undefined,
  mayManageSettings: true,
  askPc: vi.fn(),
  askVersions: vi.fn(),
  save: vi.fn(),
  refetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetCompanionDevice: (_options: object, _key: unknown, options: object) => {
    state.askPc(options);
    return { data: state.pc, isError: state.isError, refetch: state.refetch };
  },
  useGetCompanionVersions: (_options: object, _key: unknown, { enabled }: { enabled: boolean }) => {
    state.askVersions(enabled);
    return { data: enabled && state.latest ? { version: state.latest } : undefined };
  },
  useRenameCompanionDevice: () => ({ mutateAsync: state.save, isPending: state.isSaving }),
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (key: string) => key === 'system.settings.manage' && state.mayManageSettings }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));

const pc = (patch: object = {}) => ({
  id: 7,
  appVersion: '1.0.0',
  autoLogoffSeconds: 30,
  lastConnection: '2026-12-25T10:00:00Z',
  ...patch,
});
const onSaved = vi.fn();
const card = () => <CompanionSettings deviceId="7" onSaved={onSaved} />;
const seconds = () => screen.getByRole('textbox', { name: 'Automatic sign-out (seconds)' });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));

beforeEach(() => {
  vi.clearAllMocks();
  state.save.mockResolvedValue({});
  state.refetch.mockResolvedValue({});
  Object.assign(state, { pc: pc(), isError: false, isSaving: false, latest: undefined, mayManageSettings: true });
});
afterEach(cleanup);

it('refuses a time out of range with a reason and saves one in range, also with Enter', async () => {
  render(card());
  expect(seconds()).toHaveValue('30');
  await userEvent.clear(seconds());
  await userEvent.type(seconds(), '5');
  await save();
  // Not silently replaced by the nearest allowed time.
  expect(seconds()).toHaveValue('5');
  expect(screen.getByText('Enter a whole number from 10 to 3600.')).toBeInTheDocument();
  await userEvent.clear(seconds());
  await userEvent.type(seconds(), '3601{Enter}');
  // Nor is the separator dropped, which would make this 125.
  await userEvent.clear(seconds());
  await userEvent.type(seconds(), '12.5{Enter}');
  expect(seconds()).toHaveValue('12.5');
  expect(state.save).not.toHaveBeenCalled();

  // One click saves the corrected time, although the field takes it over only now.
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  await userEvent.clear(seconds());
  await userEvent.type(seconds(), '90{Enter}');
  expect(state.save).toHaveBeenCalledExactlyOnceWith({ path: { id: 7 }, body: { autoLogoffSeconds: 90 } });
  expect(state.success).toHaveBeenCalledWith({ title: 'Automatic sign-out saved' });
  expect(state.refetch).toHaveBeenCalled();
  expect(onSaved).toHaveBeenCalled();
});

it('keeps what was entered when saving fails, and says why', async () => {
  state.save.mockRejectedValue(new Error('No connection'));
  render(card());
  await userEvent.clear(seconds());
  await userEvent.type(seconds(), '90');
  await save();
  expect(state.error).toHaveBeenCalledWith({
    title: 'The automatic sign-out could not be saved',
    description: 'No connection',
  });
  expect(seconds()).toHaveValue('90');
  expect(onSaved).not.toHaveBeenCalled();
});

it('shows the saved time until the server confirms it, and follows the server from then on', async () => {
  const view = render(card());
  await userEvent.clear(seconds());
  await userEvent.type(seconds(), '90');
  await save();
  // The stored time has not arrived again yet, or could not be loaded.
  expect(seconds()).toHaveValue('90');
  // Somebody else was faster: 90 never arrives.
  state.pc = pc({ autoLogoffSeconds: 120 });
  view.rerender(card());
  expect(seconds()).toHaveValue('120');
});

it('stays focused and enabled while it saves: a disabled field goes back to the old time in a browser', () => {
  state.isSaving = true;
  render(card());
  expect(seconds()).toBeEnabled();
  expect(seconds()).toHaveAttribute('readonly');
});

it('says when the PC was last connected, and keeps that up to date', () => {
  render(card());
  expect(screen.getByText('Last connection').nextElementSibling).toHaveTextContent(/2026/);
  expect(state.askPc).toHaveBeenCalledWith(expect.objectContaining({ refetchInterval: 30_000 }));
});

it('follows a time that was changed elsewhere until it is edited', () => {
  const view = render(card());
  state.pc = pc({ autoLogoffSeconds: 120 });
  view.rerender(card());
  expect(seconds()).toHaveValue('120');
});

it.each([
  ['1.0.0', '2.0.0', true],
  ['2.0.0', '2.0.0', false],
  ['2.1.0', '2.0.0', false],
  ['dev', '2.0.0', false],
  [null, '2.0.0', false],
  ['', '2.0.0', false],
  ['1.0.0', 'nightly', false],
  ['1.0.0', undefined, false],
])('with app %s and server %s: update available is %s', (appVersion, latest, isOutdated) => {
  state.pc = pc({ appVersion });
  state.latest = latest;
  render(card());
  expect(screen.getByText(appVersion || 'Unknown')).toBeInTheDocument();
  expect(screen.queryByText('Update available') !== null).toBe(isOutdated);
});

it('shows the version of an iPad without comparing it: the server has no app for it', () => {
  state.pc = pc({ platform: 'ipados', appVersion: '1.0.0' });
  state.latest = '2.0.0';
  render(card());
  expect(screen.getByText('1.0.0')).toBeInTheDocument();
  expect(screen.queryByText('Update available')).toBeNull();
  expect(state.askVersions).not.toHaveBeenCalled();
});

it('does not ask for the newest version without the permission for it', () => {
  state.latest = '2.0.0';
  state.mayManageSettings = false;
  render(card());
  expect(state.askVersions).toHaveBeenCalledWith(false);
  expect(state.askVersions).not.toHaveBeenCalledWith(true);
  expect(screen.getByText('1.0.0')).toBeInTheDocument();
  expect(screen.queryByText('Update available')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says when the PC could not be loaded, but keeps what it knows', () => {
  Object.assign(state, { pc: undefined, isError: true });
  const view = render(card());
  expect(screen.getByText('The settings of this device could not be loaded')).toBeInTheDocument();
  state.pc = pc();
  view.rerender(card());
  expect(seconds()).toBeInTheDocument();
});

const ipad = (photos: object = {}, patch: object = {}) =>
  pc({
    platform: 'ipados',
    cameraAccess: 'allowed',
    pinPhotoSettings: { allowed: true, recorded: true, chosen: null, notice: true, ...photos },
    ...patch,
  });
const photos = () => screen.getByRole('switch', { name: /^Take photos after a wrong PIN/ });

it('switches photos after a wrong PIN on and off for an iPad, and says when nobody chose yet', async () => {
  state.pc = ipad();
  const view = render(card());
  expect(photos()).not.toBeChecked();
  expect(screen.getByText('Not chosen yet: this iPad takes no photos.')).toBeInTheDocument();
  await userEvent.click(photos());
  expect(state.save).toHaveBeenLastCalledWith({ path: { id: 7 }, body: { pinPhotos: true } });
  expect(state.success).toHaveBeenCalledWith({ title: 'Photos after a wrong PIN saved' });
  expect(state.refetch).toHaveBeenCalled();
  state.pc = ipad({ chosen: true });
  view.rerender(card());
  expect(photos()).toBeChecked();
  expect(screen.queryByText(/^Not chosen yet/)).toBeNull();
  state.save.mockRejectedValue(new Error('No connection'));
  await userEvent.click(photos());
  expect(state.save).toHaveBeenLastCalledWith({ path: { id: 7 }, body: { pinPhotos: false } });
  expect(state.error).toHaveBeenCalledWith({ title: 'The choice could not be saved', description: 'No connection' });
});

it.each([
  [{ allowed: false, chosen: true }, 'denied', /allows no photos on iPads/],
  [{ recorded: false, chosen: true }, 'denied', /does not record what happens on devices/],
  [{ chosen: true }, 'denied', /Allow it in the Settings app of the iPad/],
  [{ chosen: true }, 'undecided', /has not asked for the camera yet/],
  [{ chosen: true }, 'none', /no camera the app can use/],
  [{ chosen: true }, 'allowed', null],
  [{ chosen: true }, null, null],
  [{ chosen: false }, 'denied', null],
])('with %o and the camera %s says what keeps an iPad from taking photos', (settings, cameraAccess, text) => {
  state.pc = ipad(settings, { cameraAccess });
  const { container } = render(card());
  const alerts = container.querySelectorAll('[data-slot="alert-description"], .alert__description');
  expect(alerts).toHaveLength(text ? 1 : 0);
  if (text) expect(screen.getByText(text)).toBeInTheDocument();
});

it('offers no photos for a PC', () => {
  state.pc = pc({ pinPhotoSettings: null });
  render(card());
  expect(screen.queryByRole('switch')).toBeNull();
});
