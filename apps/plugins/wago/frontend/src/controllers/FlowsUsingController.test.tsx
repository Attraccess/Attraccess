import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FlowsUsingController } from './FlowsUsingController';

const request = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/plugins-frontend-sdk', async (original) => ({
  ...(await original<object>()),
  createPluginApiClient: () => ({ request }),
}));

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FlowsUsingController controllerId={7} />
    </QueryClientProvider>,
  );

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('lists the flows of every resource and the global ones', async () => {
  request.mockResolvedValue({
    flows: [
      { id: 1, name: 'Power', resourceName: 'Laser' },
      { id: 2, name: 'Night shift', resourceName: null },
    ],
  });
  show();
  expect(screen.getByText('Checking which flows use this controller…')).toBeTruthy();
  expect((await screen.findAllByRole('listitem')).map((item) => item.textContent)).toEqual([
    'Power (Laser)',
    'Night shift',
  ]);
  expect(request).toHaveBeenCalledWith('/devices/wago/7/flows');
});

it('says when no flow uses the controller', async () => {
  request.mockResolvedValue({ flows: [] });
  show();
  expect(await screen.findByText('No flow uses this controller.')).toBeTruthy();
});

it('says that the flows could not be checked', async () => {
  request.mockRejectedValue(new Error('offline'));
  show();
  expect(await screen.findByText('The flows could not be checked')).toBeTruthy();
  expect(screen.getByText(/You can still remove it/)).toBeTruthy();
});
