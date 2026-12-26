// The on-demand timeline verification against a real query: a failed run says so and hides the earlier result
import '@testing-library/jest-dom/vitest';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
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

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true } } });
  render(
    <QueryClientProvider client={client}>
      <VerificationSection resourceId={1} range={rangeToBounds('1')} />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => verify.mockReset());
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
});

it('says that a run failed, hides the earlier result and clears the message on the next success', async () => {
  mount();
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

it('keeps the message while another run after a failed one is under way', async () => {
  mount();
  verify.mockRejectedValueOnce(new Error('down'));
  await run();
  await screen.findByText(failure);

  let finish: (value: unknown) => void = () => undefined;
  verify.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await run();
  await waitFor(() => expect(verify).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId('diagnostics-run-verification')).toHaveAttribute('data-pending', 'true');
  expect(screen.getByText(failure)).toBeInTheDocument();

  finish(result);
  expect(await screen.findByText('Timeline consistent')).toBeInTheDocument();
  expect(screen.queryByText(failure)).toBeNull();
});

it('does not run again on its own when the window gets the focus or everything is reloaded', async () => {
  const client = mount();
  verify.mockResolvedValueOnce(result);
  await run();
  await screen.findByText('Timeline consistent');

  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    // The client refetches a few microtasks later.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // As the live updates do after they were interrupted.
    await client.invalidateQueries();
  });
  expect(verify).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Timeline consistent')).toBeInTheDocument();
});
