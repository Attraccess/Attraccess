import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { client } from '@attraccess/react-query-client';
import { DevicePictures } from './DevicePictures';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

const read = vi.fn<() => Promise<object>>();
const save = vi.fn<(body: unknown) => Promise<object>>();
client.setConfig({
  baseUrl: 'http://attraccess',
  fetch: async (request) => {
    const sent = request as Request;
    return Response.json(await (sent.method === 'PATCH' ? save(await sent.json()) : read()));
  },
});
const on = { downloadProductPictures: true };
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DevicePictures />
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('saves at once, says so and keeps the keyboard focus', async () => {
  read.mockResolvedValue(on);
  save.mockResolvedValue({ downloadProductPictures: false });
  show();
  const control = await screen.findByRole('switch');
  expect(control).toBeChecked();
  await userEvent.click(control);
  expect(save).toHaveBeenCalledWith({ downloadProductPictures: false });
  await waitFor(() => expect(control).not.toBeChecked());
  expect(control).toHaveFocus();
  expect(toast.success).toHaveBeenCalledTimes(1);
});

it('stays as it was when it cannot be saved', async () => {
  read.mockResolvedValue(on);
  save.mockRejectedValue(new Error('offline'));
  show();
  await userEvent.click(await screen.findByRole('switch'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('switch')).toBeChecked();
});

it('shows no switch, which would look turned off, while the setting is not known', async () => {
  read.mockRejectedValue(new Error('offline'));
  show();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(await screen.findByText(/could not be loaded|konnte nicht geladen/)).toBeInTheDocument();
  expect(screen.queryByRole('switch')).toBeNull();
});
