import { Providers } from '@attraccess/ui';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render as renderUI, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BillingDashboardTopupCard } from './index';
const state = vi.hoisted(() => ({
  enabled: true,
  loading: false,
  error: false,
  balance: 0,
  balanceData: undefined as { value: number } | undefined,
  readers: [{ id: 'reader-1', name: 'Front desk' }],
  configuration: { currency: 'EUR', minorUnit: 2 } as { currency: string; minorUnit: number } | undefined,
  mutate: vi.fn(),
  invalidate: vi.fn(),
  pending: false,
  toast: vi.fn(),
  finish: (): void => undefined,
  callbacks: {} as { onSuccess: (transaction: { id: number }) => void; onError: (error: Error) => void },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => false }),
    useNumberFormatter: () => String,
  }))()),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 7 } }) }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => ({ apiError: state.toast }) }));
vi.mock('./transactionProcessingStatus', () => ({
  TransactionProcessingCard: ({
    transactionId,
    onProcessingComplete,
  }: {
    transactionId: number;
    onProcessingComplete: () => void;
  }) => {
    state.finish = onProcessingComplete;
    return <button onClick={onProcessingComplete}>Complete transaction {transactionId}</button>;
  },
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: state.configuration }),
  useGetSumUpConfiguration: () => ({
    data: { enabled: state.enabled },
    isLoading: state.loading,
    isError: state.error,
  }),
  useGetSumUpReaders: () => ({ data: state.readers }),
  useGetBillingBalance: () => {
    // The same object while the value stays, as react-query hands it out: the card resets its amount on a new one.
    if (state.balanceData?.value !== state.balance) state.balanceData = { value: state.balance };
    return { data: state.balanceData };
  },
  useGetBillingTransactionsKey: 'transactions',
  useTopUpWithSumUpReader: (_mutationKey: unknown, callbacks: typeof state.callbacks) => {
    state.callbacks = callbacks;
    return { mutate: state.mutate, isPending: state.pending };
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.enabled = true;
  state.loading = false;
  state.error = false;
  state.balance = 0;
  state.pending = false;
  state.readers = [{ id: 'reader-1', name: 'Front desk' }];
  state.configuration = { currency: 'EUR', minorUnit: 2 };
});
afterEach(cleanup);
it('tops up the desired amount plus existing debt in currency minor units', () => {
  state.balance = -250;
  const complete = vi.fn();
  render(<BillingDashboardTopupCard desiredAmount={10} onProcessingComplete={complete} />);
  fireEvent.click(screen.getByRole('button', { name: 'actions.topUp' }));
  expect(state.mutate).toHaveBeenCalledWith({ body: { amount: 1300, readerId: 'reader-1' } });
  act(() => state.callbacks.onSuccess({ id: 19 }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['transactions'] });
  fireEvent.click(screen.getByRole('button', { name: 'Complete transaction 19' }));
  expect(complete).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'actions.topUp' })).toBeTruthy();
});
it('uses the default amount and reports mutation errors without starting transaction tracking', () => {
  render(<BillingDashboardTopupCard />);
  fireEvent.click(screen.getByRole('button', { name: 'actions.topUp' }));
  expect(state.mutate).toHaveBeenCalledWith({ body: { amount: 1000, readerId: 'reader-1' } });
  const error = new Error('Reader offline');
  act(() => state.callbacks.onError(error));
  expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ error, baseTranslationKey: 'api' }));
  expect(screen.queryByText(/Complete transaction/)).toBeNull();
});
it('starts one checkout for a double click or double Enter, and another after an error or a finished top-up', async () => {
  render(<BillingDashboardTopupCard />);
  const button = screen.getByRole('button', { name: 'actions.topUp' });
  const form = screen.getByRole('textbox').closest('form') as HTMLFormElement;
  // The mocked mutation never turns pending, like the render between a double click's two presses.
  await userEvent.dblClick(button);
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(state.mutate).toHaveBeenCalledOnce();

  act(() => state.callbacks.onError(new Error('Reader offline')));
  await userEvent.type(button, '{Enter}{Enter}', { skipClick: true });
  fireEvent.submit(form);
  expect(state.mutate).toHaveBeenCalledTimes(2);

  act(() => state.callbacks.onSuccess({ id: 19 }));
  fireEvent.click(screen.getByRole('button', { name: 'Complete transaction 19' }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.topUp' }));
  expect(state.mutate).toHaveBeenCalledTimes(3);
});
it('offers no top-up and no amount in the label for an emptied field', async () => {
  render(<BillingDashboardTopupCard />);
  const input = screen.getByRole('textbox');
  await userEvent.clear(input);
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'actions.topUpWithoutAmount' })).toBeDisabled();
  fireEvent.submit(input.closest('form') as HTMLFormElement);
  expect(state.mutate).not.toHaveBeenCalled();
});
it.each(['0', '0.001', '0.5'])('charges nothing for a typed %s, by click or by Enter', async (typed) => {
  render(<BillingDashboardTopupCard />);
  const input = screen.getByRole('textbox');
  await userEvent.clear(input);
  await userEvent.type(input, typed);
  const button = screen.getByRole('button', { name: 'actions.topUpWithoutAmount' });
  expect(button).toBeDisabled();
  await userEvent.type(input, '{Enter}');
  expect(state.mutate).not.toHaveBeenCalled();
  // Only now the field shows the minimum, and the next press charges what it shows.
  expect(input).toHaveValue('1');
  await userEvent.type(input, '{Enter}');
  expect(state.mutate).toHaveBeenCalledExactlyOnceWith({ body: { amount: 100, readerId: 'reader-1' } });
});
it('keeps the button enabled when the same amount is typed again', async () => {
  render(<BillingDashboardTopupCard />);
  const input = screen.getByRole('textbox');
  await userEvent.clear(input);
  await userEvent.paste('10');
  expect(screen.getByRole('button', { name: 'actions.topUp' })).toBeEnabled();
});
it('charges the minimum it shows when less is asked for', () => {
  render(<BillingDashboardTopupCard desiredAmount={0} />);
  expect(screen.getByRole('textbox')).toHaveValue('1');
  fireEvent.click(screen.getByRole('button', { name: 'actions.topUp' }));
  expect(state.mutate).toHaveBeenCalledWith({ body: { amount: 100, readerId: 'reader-1' } });
});
it('starts a checkout on the first click after typing into a field that was left empty', async () => {
  render(<BillingDashboardTopupCard />);
  const input = screen.getByRole('textbox');
  const button = screen.getByRole('button', { name: /^actions\.topUp/ });
  await userEvent.clear(input);
  await userEvent.tab();
  await userEvent.type(input, '0');
  expect(button).toBeDisabled();
  await userEvent.clear(input);
  await userEvent.type(input, '20');
  await userEvent.click(button);
  expect(state.mutate).toHaveBeenCalledExactlyOnceWith({ body: { amount: 2000, readerId: 'reader-1' } });
});
it('keeps the next checkout when the previous one is reported as finished again', () => {
  const complete = vi.fn();
  render(<BillingDashboardTopupCard onProcessingComplete={complete} />);
  const start = () => fireEvent.click(screen.getByRole('button', { name: 'actions.topUp' }));
  start();
  act(() => state.callbacks.onSuccess({ id: 19 }));
  const finishFirst = state.finish;
  act(() => finishFirst());
  start();
  act(() => finishFirst());
  start();
  expect(state.mutate).toHaveBeenCalledTimes(2);
  act(() => state.callbacks.onSuccess({ id: 20 }));
  act(() => finishFirst());
  expect(screen.getByRole('button', { name: 'Complete transaction 20' })).toBeTruthy();
  expect(complete).toHaveBeenCalledOnce();
});
it('shows and charges the same amount when more decimals than the currency has are typed', async () => {
  render(<BillingDashboardTopupCard />);
  const input = screen.getByRole('textbox');
  await userEvent.clear(input);
  await userEvent.type(input, '1.005');
  await userEvent.tab();
  expect(input).toHaveValue('1.01');
  fireEvent.submit(input.closest('form') as HTMLFormElement);
  expect(state.mutate).toHaveBeenCalledWith({ body: { amount: 101, readerId: 'reader-1' } });
});
it('does not submit without a reader or currency configuration', () => {
  state.readers = [];
  const view = render(<BillingDashboardTopupCard />);
  expect((screen.getByRole('button', { name: 'actions.topUp' }) as HTMLButtonElement).disabled).toBe(true);
  state.readers = [{ id: 'reader-1', name: 'Front desk' }];
  state.configuration = undefined;
  view.rerender(<BillingDashboardTopupCard />);
  fireEvent.click(screen.getByRole('button', { name: 'actions.topUp' }));
  expect(state.mutate).not.toHaveBeenCalled();
});
it('shows unavailable and loading states without payment controls', () => {
  state.loading = true;
  const view = render(<BillingDashboardTopupCard title="Top up" />);
  expect(screen.queryByRole('button', { name: 'actions.topUp' })).toBeNull();
  state.loading = false;
  state.enabled = false;
  view.rerender(<BillingDashboardTopupCard />);
  expect(screen.getByText('unavailable.title')).toBeTruthy();
  state.enabled = true;
  state.error = true;
  view.rerender(<BillingDashboardTopupCard />);
  expect(screen.getByText('unavailable.description')).toBeTruthy();
  expect(state.mutate).not.toHaveBeenCalled();
});

function render(ui: ReactElement) {
  return renderUI(ui, {
    wrapper: ({ children }) => (
      <MemoryRouter>
        <Providers>{children}</Providers>
      </MemoryRouter>
    ),
  });
}
