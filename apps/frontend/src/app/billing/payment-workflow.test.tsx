import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceBillingInfoEditor } from '../resources/details/resourceBillingInfo/editor';
import { ApiKeyCard } from './administration/sumup/configuration/apiKey';
import { RefundModal } from './dashboard/summary/transactionDetailsModal/refund';
import { RefundDrawer } from './dashboard/summary/transactionDetailsModal/refund/RefundDrawer';
import { TransactionProcessingCard } from './dashboard/topup/transactionProcessingStatus';
const state = vi.hoisted(() => ({
  enabled: true,
  loading: false,
  permitted: true,
  /** The transaction a refund is pending for. */
  pendingRefundOf: undefined as number | undefined,
  transaction: { id: 7, userId: 42, amount: -1234, refundableAmount: 1234 },
  refetch: vi.fn(),
  transactionQuery: vi.fn(),
  configuration: { minorUnit: 2, currency: 'EUR' } as { minorUnit: number; currency: string } | undefined,
  mutateKey: vi.fn(),
  refund: vi.fn(),
  setMeterRate: vi.fn().mockResolvedValue(undefined),
  meters: [{ id: 42, name: 'Heartbeats', creditsPerUnit: 5 }],
  invalidate: vi.fn(),
  success: vi.fn(),
  apiError: vi.fn(),
  live: undefined as ((transaction: { id: number; status: string }) => void) | undefined,
  callbacks: {} as Record<string, { onSuccess: () => void; onError: (error: Error) => void }>,
}));
vi.mock('@attraccess/react-query-client', () => ({
  BillingTransactionStatus: { PENDING: 'pending', COMPLETED: 'completed', FAILED: 'failed' },
  useGetSumUpConfiguration: () => ({ data: { enabled: state.enabled }, isLoading: state.loading }),
  useGetSumUpConfigurationKey: 'sumup-config',
  useGetSumUpReadersKey: 'readers',
  useSetSumUpApiKey: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.key = callbacks;
    return { mutate: state.mutateKey };
  },
  useGetBillingTransaction: (...args: unknown[]) => {
    state.transactionQuery(...args);
    return { data: state.transaction, refetch: state.refetch };
  },
  useGetBillingConfiguration: () => ({ data: state.configuration }),
  useRefundTransaction: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.refund = callbacks;
    return { mutate: state.refund };
  },
  UseRefundTransactionKeyFn: (key: unknown[]) => ['refund', ...key],
  useGetBillingTransactionsKey: 'transactions',
  UseGetBillingTransactionKeyFn: (input: unknown) => ['transaction', input],
  UseGetBillingBalanceKeyFn: (input: unknown) => ['balance', input],
  useGetBillingTransactions: () => ({ data: undefined }),
  useGetResourceBillingConfiguration: () => ({ data: undefined }),
  useListResourceMeters: () => ({ data: state.meters }),
  useSetResourceMeterRate: () => ({ mutateAsync: state.setMeterRate }),
  ProjectSwitchCharging: {
    CONTINUE: 'continue',
    CONTINUE_PER_PART_ROUNDING: 'continue-per-part-rounding',
    NEW_SESSION: 'new-session',
  },
  useSetResourceMeterAllocation: () => ({ mutateAsync: vi.fn() }),
  UseListResourceMetersKeyFn: (input: unknown) => ['meters', input],
  UseGetResourceMeteringStatusKeyFn: (input: unknown) => ['status', input],
  ResourceMeterAllocation: { SHARED: 'shared', PER_SESSION: 'per-session' },
  UseGetResourceBillingConfigurationKeyFn: (input: unknown) => ['resource-billing', input],
  useUpdateResourceBillingConfiguration: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.resource = callbacks;
    return { mutate: state.refund };
  },
}));
vi.mock('../resources/details/resourceBillingInfo/metering/MeterNotices', () => ({
  MeterSetupNotice: () => null,
  MeterSettlementNotices: () => null,
}));
vi.mock('../resources/details/meters/MeterNameEditor', () => ({ MeterNameEditor: () => null }));
vi.mock('./dashboard/summary/live-updates', () => ({
  useLiveTransactionUpdates: ({ onUpdate }: { onUpdate: typeof state.live }) => {
    state.live = onUpdate;
  },
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 3 }, hasPermission: () => state.permitted }) }));
vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
  useIsMutating: ({ mutationKey }: { mutationKey: unknown[] }) => (mutationKey[1] === state.pendingRefundOf ? 1 : 0),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.enabled = true;
  state.loading = false;
  state.permitted = true;
  state.pendingRefundOf = undefined;
  state.transaction = { id: 7, userId: 42, amount: -1234, refundableAmount: 1234 };
  state.configuration = { minorUnit: 2, currency: 'EUR' };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('validates and saves SumUp credentials, refreshing readers and exposing API errors', () => {
  render(
    <MemoryRouter>
      <ApiKeyCard />
    </MemoryRouter>,
  );
  expect(screen.getByText('Enabled')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(state.mutateKey).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/API Key/), { target: { value: 'sumup-secret' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(state.mutateKey).toHaveBeenCalledWith({ body: { apiKey: 'sumup-secret' } });
  act(() => state.callbacks.key.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['sumup-config'] });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['readers'] });
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Credentials updated' }));
  const error = new Error('Rejected');
  act(() => state.callbacks.key.onError(error));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error }));
});
it.each([true, false])('renders credential configuration loading state (%s)', (loading) => {
  state.loading = loading;
  state.enabled = false;
  render(
    <MemoryRouter>
      <ApiKeyCard />
    </MemoryRouter>,
  );
  expect(screen.getByText(loading ? 'Loading...' : 'Disabled')).toBeInTheDocument();
});
it("submits a billing manager's partial refund of another user's transaction and refreshes that user", async () => {
  // The signed-in user is 3; the transaction belongs to the selected user 42.
  render(
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>,
  );
  expect(state.transactionQuery).toHaveBeenCalledWith({ path: { userId: 42, transactionId: 7 } }, undefined, {
    enabled: true,
  });
  fireEvent.click(screen.getByText('Open refund'));
  const amount = screen.getByRole('textbox', { name: 'Amount' });
  expect(amount).toHaveValue('12.34');
  fireEvent.change(amount, { target: { value: '5.25' } });
  fireEvent.blur(amount);
  fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
  expect(state.refund).toHaveBeenCalledWith({ path: { transactionId: 7 }, body: { amount: 525 } });
  const expectReload = () => {
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['transactions'] });
    expect(state.invalidate).toHaveBeenCalledWith({
      queryKey: ['transaction', { path: { userId: 42, transactionId: 7 } }],
    });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['balance', { path: { userId: 42 } }] });
  };
  const error = new Error('Refund rejected');
  act(() => state.callbacks.refund.onError(error));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error }));
  expectReload();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  state.invalidate.mockClear();
  act(() => state.callbacks.refund.onSuccess());
  expectReload();
  expect(state.success).toHaveBeenCalledWith({ title: 'Refund successful', description: 'Refund was successful' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('suggests what is still refundable and takes no more', () => {
  state.transaction = { ...state.transaction, amount: 1000, refundableAmount: 600 };
  render(<RefundHarness />);
  fireEvent.click(screen.getByText('Open refund'));
  expect(state.refetch).toHaveBeenCalled();
  const amount = screen.getByRole('textbox', { name: 'Amount' });
  expect(amount).toHaveValue('6.00');
  const form = amount.closest('form') as HTMLFormElement;
  for (const value of ['6.01', '0', '']) {
    fireEvent.change(amount, { target: { value } });
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
    fireEvent.submit(form);
  }
  expect(state.refund).not.toHaveBeenCalled();
});
it('keeps a typed amount across a reload, lowers it when less is left and stays open when nothing is', () => {
  const view = render(<RefundHarness />);
  fireEvent.click(screen.getByText('Open refund'));
  const amount = screen.getByRole('textbox', { name: 'Amount' });
  const reload = (refundableAmount: number) => {
    state.transaction = { ...state.transaction, refundableAmount };
    view.rerender(<RefundHarness />);
  };
  fireEvent.change(amount, { target: { value: '5,25' } });
  reload(1000);
  expect(amount).toHaveValue('5,25');
  reload(400);
  expect(amount).toHaveValue('4.00');
  reload(0);
  expect(amount).toHaveValue('0.00');
  expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  // Nothing is left to open a drawer for.
  expect(screen.queryByText('Open refund')).toBeNull();
});
it('focuses the amount after a refusal, so that Escape still reaches the drawer once the button disables', () => {
  render(<RefundHarness />);
  fireEvent.click(screen.getByText('Open refund'));
  fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
  act(() => state.callbacks.refund.onError(new Error('Refund rejected')));
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveFocus();
});
it('does not close the drawer of another transaction when a refund answers late', () => {
  const close = vi.fn();
  const view = render(<RefundDrawer key={7} isOpen onOpenChange={close} userId={42} transactionId={7} />);
  fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
  const late = state.callbacks.refund;
  view.rerender(<RefundDrawer key={8} isOpen onOpenChange={close} userId={42} transactionId={8} />);
  act(() => late.onSuccess());
  expect(close).not.toHaveBeenCalled();
  expect(state.success).toHaveBeenCalledOnce();
});
it('offers no refund action when nothing is left', () => {
  state.transaction = { ...state.transaction, refundableAmount: 0 };
  render(<RefundHarness />);
  expect(screen.queryByText('Open refund')).toBeNull();
});
it('opens the refund drawer with the full transaction amount again after a cancelled edit', async () => {
  render(
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>,
  );
  fireEvent.click(screen.getByText('Open refund'));
  const amount = screen.getByRole('textbox', { name: 'Amount' });
  fireEvent.change(amount, { target: { value: '5.25' } });
  fireEvent.blur(amount);
  fireEvent.keyDown(amount, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByText('Open refund'));
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('12.34');
  expect(state.refund).not.toHaveBeenCalled();
});
it('submits the refund on Enter without a native form submission that would reload the page', () => {
  render(
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>,
  );
  fireEvent.click(screen.getByText('Open refund'));
  const form = screen.getByRole('textbox', { name: 'Amount' }).closest('form') as HTMLFormElement;
  // fireEvent returns false when a handler called preventDefault.
  expect(fireEvent.submit(form)).toBe(false);
  expect(state.refund).toHaveBeenCalledWith({ path: { transactionId: 7 }, body: { amount: 1234 } });
});
it('does not send a second refund on Enter while one is in flight', () => {
  // Pending for this transaction, whichever drawer sent it.
  state.pendingRefundOf = 7;
  render(
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>,
  );
  fireEvent.click(screen.getByText('Open refund'));
  const form = screen.getByRole('textbox', { name: 'Amount' }).closest('form') as HTMLFormElement;
  fireEvent.submit(form);
  expect(state.refund).not.toHaveBeenCalled();
});
it('sends one refund per opening when submitted twice before the drawer re-renders, and again after an error', () => {
  render(
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>,
  );
  fireEvent.click(screen.getByText('Open refund'));
  const form = screen.getByRole('textbox', { name: 'Amount' }).closest('form') as HTMLFormElement;
  // The mocked mutation never turns pending, like the render between a double click's two presses.
  fireEvent.submit(form);
  fireEvent.submit(form);
  fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
  expect(state.refund).toHaveBeenCalledOnce();
  act(() => state.callbacks.refund.onError(new Error('Refund rejected')));
  fireEvent.submit(form);
  expect(state.refund).toHaveBeenCalledTimes(2);
});
it('sends another refund when the drawer is opened again after a refund', async () => {
  render(
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>,
  );
  const submit = () => {
    fireEvent.click(screen.getByText('Open refund'));
    fireEvent.submit(screen.getByRole('textbox', { name: 'Amount' }).closest('form') as HTMLFormElement);
  };
  submit();
  act(() => state.callbacks.refund.onSuccess());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  submit();
  expect(state.refund).toHaveBeenCalledTimes(2);
});
it('hides refunds without permission or billing configuration', () => {
  state.permitted = false;
  const view = render(
    <RefundModal userId={5} transactionId={7}>
      {(open) => <button onClick={open}>Refund</button>}
    </RefundModal>,
  );
  expect(screen.queryByRole('button')).toBeNull();
  // Without the permission the transaction is not even loaded.
  expect(state.transactionQuery).toHaveBeenCalledWith({ path: { userId: 5, transactionId: 7 } }, undefined, {
    enabled: false,
  });
  view.unmount();
  state.permitted = true;
  state.configuration = undefined;
  render(
    <RefundModal userId={5} transactionId={7}>
      {(open) => <button onClick={open}>Refund</button>}
    </RefundModal>,
  );
  expect(screen.queryByRole('button')).toBeNull();
});
it.each(['completed', 'failed'])(
  'waits for the matching transaction to be %s before notifying completion',
  (status) => {
    vi.useFakeTimers();
    const complete = vi.fn();
    render(
      <MemoryRouter>
        <TransactionProcessingCard transactionId={7} onProcessingComplete={complete} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    act(() => {
      state.live?.({ id: 8, status });
      vi.advanceTimersByTime(1000);
    });
    expect(complete).not.toHaveBeenCalled();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    act(() => state.live?.({ id: 7, status }));
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(complete).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(complete).toHaveBeenCalledOnce();
  },
);

it('edits all resource rates and converts them to minor units', async () => {
  render(
    <ResourceBillingInfoEditor resourceId={9}>
      {(open) => <button onClick={open}>Edit rates</button>}
    </ResourceBillingInfoEditor>,
  );
  fireEvent.click(screen.getByText('Edit rates'));
  for (const [name, value] of [
    ['EUR per usage', '1.25'],
    ['EUR per minute', '2.5'],
    ['EUR per operating minute', '3.75'],
    ['Heartbeats — per measured value (EUR)', '0.3'],
  ]) {
    const input = screen.getByRole('textbox', { name });
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  }
  // Continuing the session is the default; the admin changes how a project switch is charged.
  expect(screen.getByRole('radio', { name: /^Continue the session/ })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: /^Treat as a new session/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.refund).toHaveBeenCalled());
  expect(state.setMeterRate).toHaveBeenCalledWith({
    path: { resourceId: 9, meterId: 42 },
    body: { creditsPerUnit: 30 },
  });
  expect(state.refund).toHaveBeenCalledWith({
    path: { resourceId: 9 },
    body: {
      creditsPerUsage: 125,
      creditsPerMinute: 250,
      creditsPerOperatingMinute: 375,
      projectSwitchCharging: 'new-session',
    },
  });
  const error = new Error('Rate rejected');
  act(() => state.callbacks.resource.onError(error));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error }));
  act(() => state.callbacks.resource.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resource-billing', { path: { resourceId: 9 } }] });
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Billing updated' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

function RefundHarness() {
  return (
    <RefundModal userId={42} transactionId={7}>
      {(open) => <button onClick={open}>Open refund</button>}
    </RefundModal>
  );
}
