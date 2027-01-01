import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SetupLoadError } from './SetupLoadError';
import { useSetupStatus } from './useSetupStatus';

/** The requests; the queries around them are real ones. */
const api = vi.hoisted(() => ({ status: vi.fn(), language: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  UseGetFirstTimeSetupStatusKeyFn: () => ['setup-status'],
  UseGetSystemLanguageKeyFn: () => ['system-language'],
  useGetFirstTimeSetupStatus: (_client: unknown, _key: unknown, options: object) =>
    useQuery({ queryKey: ['setup-status'], queryFn: api.status, ...options }),
  useGetSystemLanguage: (_client: unknown, _key: unknown, options: object) =>
    useQuery({ queryKey: ['system-language'], queryFn: api.language, ...options }),
}));

const STATUS = { available: true, stepsCompleted: { app: true, smtp: true, license: true, admin: false } };
const noAnswer = () => new Promise(() => undefined);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function Probe() {
  const { isReady, hasFailed, isRetrying, retry, isLanguageConfigured } = useSetupStatus();
  if (isReady) return <p>{isLanguageConfigured ? 'Wizard' : 'Wizard at the wrong step'}</p>;
  return hasFailed ? <SetupLoadError isRetrying={isRetrying} onRetry={retry} /> : <p>Spinner</p>;
}
let queryClient: QueryClient;
const show = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Probe />
    </QueryClientProvider>,
  );
const retryButton = () => screen.getByRole('button', { name: 'Try again' });

beforeEach(() => {
  vi.useFakeTimers();
  api.status.mockReset();
  api.language.mockReset().mockResolvedValue({ configured: true });
  // The app's own rule: three retries, about seven seconds.
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: 3 } } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each([
  ['fails', () => Promise.reject(new Error('Bad gateway'))],
  ['gets no answer', noAnswer],
])('offers a retry within 15 seconds when the first request %s', async (_case, answer) => {
  api.status.mockImplementation(answer);
  show();
  expect(screen.getByText('Spinner')).toBeInTheDocument();
  await wait(14_000);
  expect(screen.getByRole('alert')).toHaveTextContent('The setup status could not be loaded');

  // Tries in the background, like the ones after the server was away, do not bring the spinner back.
  act(() => void queryClient.invalidateQueries());
  await wait(1_000);
  expect(screen.getByRole('alert')).toBeInTheDocument();

  api.status.mockResolvedValue(STATUS);
  fireEvent.click(retryButton());
  await wait(0);
  await wait(0);
  expect(screen.getByText('Wizard')).toBeInTheDocument();
});

it('shows that it tries again, and offers another retry when that gets no answer either', async () => {
  api.status.mockImplementation(noAnswer);
  show();
  await wait(10_000);
  const calls = api.status.mock.calls.length;
  fireEvent.click(retryButton());
  await wait(0);
  expect(api.status.mock.calls.length).toBeGreaterThan(calls);
  expect(retryButton()).toHaveAttribute('data-pending', 'true');
  expect(screen.getByRole('alert')).toBeInTheDocument();
  await wait(10_000);
  expect(retryButton()).not.toHaveAttribute('data-pending', 'true');
});

it('keeps showing that it tries again when that stops a try in the background', async () => {
  api.status.mockRejectedValue(new Error('Bad gateway'));
  show();
  await wait(14_000);
  act(() => void queryClient.invalidateQueries());
  await wait(500);
  fireEvent.click(retryButton());
  await wait(3_000);
  expect(retryButton()).toHaveAttribute('data-pending', 'true');
  await wait(6_000);
  expect(retryButton()).not.toHaveAttribute('data-pending', 'true');
});

it('opens by itself when a later try in the background succeeds', async () => {
  api.status.mockRejectedValue(new Error('Bad gateway'));
  show();
  await wait(14_000);
  api.status.mockResolvedValue(STATUS);
  await wait(6_000);
  expect(screen.getByText('Wizard')).toBeInTheDocument();
});

it('waits for the language, too, when the server was away while the page loaded', async () => {
  api.status.mockRejectedValue(new Error('Bad gateway'));
  api.language.mockRejectedValue(new Error('Bad gateway'));
  show();
  await wait(14_000);
  api.status.mockResolvedValue(STATUS);
  await wait(6_000);
  expect(screen.getByRole('alert')).toBeInTheDocument();
  api.language.mockResolvedValue({ configured: true });
  await wait(14_000);
  expect(screen.getByText('Wizard')).toBeInTheDocument();
});

it('offers a retry when only the language gets no answer', async () => {
  api.status.mockResolvedValue(STATUS);
  api.language.mockImplementation(noAnswer);
  show();
  await wait(10_000);
  api.language.mockResolvedValue({ configured: true });
  fireEvent.click(retryButton());
  await wait(0);
  await wait(0);
  expect(screen.getByText('Wizard')).toBeInTheDocument();
});

it('keeps the page when a later request fails', async () => {
  api.status.mockResolvedValueOnce(STATUS).mockRejectedValue(new Error('Bad gateway'));
  show();
  await wait(0);
  expect(screen.getByText('Wizard')).toBeInTheDocument();
  act(() => void queryClient.invalidateQueries());
  await wait(20_000);
  expect(api.status.mock.calls.length).toBeGreaterThan(3);
  expect(screen.getByText('Wizard')).toBeInTheDocument();
});

it('looks for a confirmation every 5 seconds while the administrator is unconfirmed, and stops then', async () => {
  const unconfirmed = { ...STATUS, stepsCompleted: { ...STATUS.stepsCompleted, admin: true } };
  api.status.mockResolvedValue(unconfirmed);
  show();
  await wait(11_000);
  expect(api.status).toHaveBeenCalledTimes(3);
  api.status.mockResolvedValue({
    available: false,
    stepsCompleted: { ...unconfirmed.stepsCompleted, license: false, adminEmailVerified: true },
  });
  await wait(5_000);
  const { length } = api.status.mock.calls;
  await wait(20_000);
  expect(api.status).toHaveBeenCalledTimes(length);
});
