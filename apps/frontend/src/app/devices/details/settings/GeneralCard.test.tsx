import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DeviceDetailsDto } from '@attraccess/react-query-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GeneralCard } from './GeneralCard';

const state = vi.hoisted(() => ({ rename: vi.fn(), success: vi.fn(), error: vi.fn(), refresh: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesRename: () => ({ mutateAsync: state.rename, isPending: false }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('../../shared/useRefreshDevices', () => ({ useRefreshDevices: () => state.refresh }));

const device = (renamable: boolean) =>
  ({ provider: 'shelly', id: 's-1', name: 'Lamp', renamable }) as unknown as DeviceDetailsDto;
beforeEach(() => {
  state.rename.mockReset().mockResolvedValue(undefined);
  state.success.mockReset();
  state.error.mockReset();
  state.refresh.mockReset();
});
afterEach(cleanup);

it('renames the device once the name was changed', async () => {
  render(<GeneralCard device={device(true)} />);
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

it('says why a name was not saved', async () => {
  state.rename.mockRejectedValue(new Error('Name taken'));
  render(<GeneralCard device={device(true)} />);
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), '2');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(state.error).toHaveBeenCalledWith({ title: 'The device could not be renamed', description: 'Name taken' }),
  );
});

it('says that a device that cannot be renamed cannot be renamed here', () => {
  render(<GeneralCard device={device(false)} />);
  expect(screen.getByText('This device cannot be renamed here.')).toBeInTheDocument();
  expect(screen.queryByRole('textbox')).toBeNull();
});
