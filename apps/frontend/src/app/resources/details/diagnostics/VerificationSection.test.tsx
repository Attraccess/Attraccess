// The on-demand timeline verification against a real query: a failed run says so and hides the earlier result
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rangeToBounds } from './diagnosticsRange';
import { VerificationSection } from './VerificationSection';

const verify = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/react-query-client', async () => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    useResourceOperatingDiagnosticsVerifyTimeline: (_options: unknown, _key: unknown, options: object) =>
      useQuery({ queryKey: ['verify'], queryFn: () => verify(), ...options }),
  };
});

const result = {
  consistent: true,
  recomputedOperatingDurationMs: 60_000,
  reportedOperatingDurationMs: 60_000,
  intervalCount: 1,
  checks: [],
};
const run = () => userEvent.click(screen.getByTestId('diagnostics-run-verification'));
const failure = 'The verification could not be run. Please try again.';

beforeEach(() => verify.mockReset());
afterEach(cleanup);

it('says that a run failed, hides the earlier result and clears the message on the next success', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VerificationSection resourceId={1} range={rangeToBounds('1')} />
    </QueryClientProvider>,
  );

  verify.mockRejectedValueOnce(new Error('down'));
  await run();
  expect(await screen.findByText(failure)).toBeInTheDocument();

  verify.mockResolvedValueOnce(result);
  await run();
  expect(await screen.findByText('Timeline consistent')).toBeInTheDocument();
  expect(screen.queryByText(failure)).toBeNull();

  verify.mockRejectedValueOnce(new Error('down'));
  await run();
  expect(await screen.findByText(failure)).toBeInTheDocument();
  expect(screen.queryByText('Timeline consistent')).toBeNull();
});
