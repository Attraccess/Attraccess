import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LicenseRequest } from './LicenseRequest';

/** The request for the connection; the query around it is a real one. */
const read = vi.hoisted(() => vi.fn());
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => ({}) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useGetFirstTimeSetupLicenseServer: (_client: unknown, _key: unknown, options: object) =>
    useQuery({ queryKey: ['license-server'], queryFn: read, ...options }),
}));

const actions = { onEnterKey: vi.fn(), onSkip: vi.fn(), onBack: vi.fn(), onSetupClosed: vi.fn() };
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LicenseRequest isActive {...actions} />
    </QueryClientProvider>,
  );
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset();
});
afterEach(() => vi.useRealTimers());

it('keeps the Instance ID and the waiting line while the API restarts', async () => {
  read.mockResolvedValueOnce({ enabled: true, instanceId: 'inst-1', connection: 'connected-live' });
  read.mockRejectedValue(new Error('Bad gateway'));
  show();
  await wait(0);
  await wait(11_000);
  expect(read.mock.calls.length).toBeGreaterThan(2);
  expect(screen.getByText('inst-1')).toBeInTheDocument();
  expect(screen.getByText('Waiting for your license…')).toBeInTheDocument();
  expect(screen.queryByText('The connection to the license server could not be checked')).toBeNull();
});

it('keeps offering the key while it tries again to read the connection', async () => {
  read.mockRejectedValueOnce(new Error('Bad gateway'));
  // The next try hangs: the query is loading again, without an error.
  read.mockReturnValue(new Promise(() => undefined));
  show();
  expect(screen.getByText('Loading…')).toBeInTheDocument();
  await wait(0);
  expect(screen.getByRole('button', { name: 'Enter key' })).toBeInTheDocument();
  await wait(6_000);
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Enter key' })).toBeInTheDocument();
  expect(screen.queryByText('Loading…')).toBeNull();
});
