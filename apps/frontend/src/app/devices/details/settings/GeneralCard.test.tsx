import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GeneralCard } from './GeneralCard';

const state = vi.hoisted(() => ({
  rename: vi.fn(),
  isPending: false,
  success: vi.fn(),
  error: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesRename: () => ({ mutateAsync: state.rename, isPending: state.isPending }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('../../shared/useRefreshDevices', () => ({ useRefreshDevices: () => state.refresh }));

const device = (renamable: boolean) => ({ provider: 'shelly', id: 's-1', name: 'Lamp', renamable });
beforeEach(() => {
  state.rename.mockReset().mockResolvedValue(undefined);
  state.isPending = false;
  state.success.mockReset();
  state.error.mockReset();
  state.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

it('renames the device once the name was changed', async () => {
  render(<GeneralCard device={device(true)} />);
  expect(screen.getByRole('heading', { level: 2, name: 'General' })).toBeInTheDocument();
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  const field = screen.getByRole('textbox', { name: 'Name' });
  await userEvent.clear(field);
  await userEvent.type(field, ' Desk lamp ');
  await userEvent.click(save);
  expect(state.rename).toHaveBeenCalledWith({
    path: { provider: 'shelly', deviceId: 's-1' },
    body: { name: 'Desk lamp' },
  });
  await waitFor(() => expect(state.success).toHaveBeenCalledWith({ title: 'Device renamed' }));
  expect(state.refresh).toHaveBeenCalled();
});

const refused = (status: number, body: object) =>
  new ApiError({} as never, { status, body, url: '', ok: false, statusText: '' } as never, 'Refused');
const offline = refused(409, {
  code: 'device_unreachable',
  message: 'The device could not be reached.',
  text: { en: 'Unreachable, in English.', de: 'Nicht erreichbar, auf Deutsch.' },
});
const save = () => userEvent.click(screen.getByRole('button', { name: /Save|Speichern/ }));

it.each([
  ['en', 'Unreachable, in English.'],
  ['de', 'Nicht erreichbar, auf Deutsch.'],
] as const)('keeps why a name was not saved on the card (%s)', async (language, text) => {
  useTranslationState.setState({ language });
  state.rename.mockRejectedValue(offline);
  render(<GeneralCard device={device(true)} />);
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), '2');
  await save();
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  const field = screen.getByRole('textbox', { name: 'Name' });
  expect(field).toHaveValue('Lamp2');
  expect(field).toHaveAccessibleDescription(expect.stringContaining(text));
  expect(state.refresh).not.toHaveBeenCalled();
  expect(state.error).not.toHaveBeenCalled();
  expect(state.success).not.toHaveBeenCalled();
});

it('drops the error once the name is edited, and once saving works', async () => {
  state.rename.mockRejectedValueOnce(offline).mockRejectedValueOnce(new Error('Name taken'));
  render(<GeneralCard device={device(true)} />);
  const field = screen.getByRole('textbox', { name: 'Name' });
  await userEvent.type(field, '2');
  await save();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  await userEvent.type(field, '3');
  expect(screen.queryByRole('alert')).toBeNull();
  await save();
  // An error without `text`, as other plugins send it, shows its message.
  expect(await screen.findByRole('alert')).toHaveTextContent('Name taken');
  await save();
  await waitFor(() => expect(state.success).toHaveBeenCalledWith({ title: 'Device renamed' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('loads the name again after a time-out, since the device may have taken it', async () => {
  state.rename.mockRejectedValue(refused(409, { code: 'timeout', message: 'No answer in time.' }));
  render(<GeneralCard device={device(true)} />);
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), '2');
  await save();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('No answer in time.');
  // The name may have changed: the title must not deny it.
  expect(alert).toHaveTextContent('Renaming was not completed');
  expect(state.refresh).toHaveBeenCalled();
});

it('says it in a message when the card is gone before the device answered', async () => {
  let fail: (error: unknown) => void = () => undefined;
  state.rename.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
  const { unmount } = render(<GeneralCard device={device(true)} />);
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), '2');
  await save();
  unmount();
  fail(offline);
  await waitFor(() =>
    expect(state.error).toHaveBeenCalledWith({
      title: 'Renaming was not completed',
      description: 'Unreachable, in English.',
    }),
  );
});

it('keeps the name as it is while it is being saved', () => {
  state.isPending = true;
  render(<GeneralCard device={device(true)} />);
  expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled();
});

it('says that the user may not rename it for a 403', async () => {
  state.rename.mockRejectedValue(refused(403, { message: 'Insufficient permissions' }));
  render(<GeneralCard device={device(true)} />);
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), '2');
  await save();
  expect(await screen.findByRole('alert')).toHaveTextContent('You are not allowed to rename this device.');
});

it('says that a device that cannot be renamed cannot be renamed here', () => {
  render(<GeneralCard device={device(false)} />);
  expect(screen.getByText('This device cannot be renamed here.')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
});
