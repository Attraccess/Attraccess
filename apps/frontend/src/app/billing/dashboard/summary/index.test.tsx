import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReactNode, useEffect } from 'react';
import { withoutPlaceholderData } from '../../../../test-utils/withoutPlaceholderData';
import { SummaryCard } from './index';
import { failedQuery } from '../../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  configuration: { currency: 'EUR', minorUnit: 2 } as { currency: string; minorUnit: number } | undefined,
  userId: 7 as number | undefined,
  balance: 12345,
  loading: false,
  transactionsLoading: false,
  transactionsFailure: undefined as object | undefined,
  transactions: [] as {
    id: number;
    amount: number;
    status: string;
    createdAt: string;
    refundOfId?: number;
    resourceUsageId?: number;
    initiatorId?: number;
    initiator?: { id: number; username: string; firstName?: string | null; lastName?: string | null };
    externalReference?: string;
  }[],
  balanceQuery: vi.fn(),
  transactionsQuery: vi.fn(),
  refund: vi.fn(),
  drawerMounted: vi.fn(),
  canRefund: true,
  refundUserIds: [] as number[],
  refundTransactionIds: [] as number[],
  detailsUserIds: [] as number[],
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslationState: () => ({ language: 'en' }),
    useTranslations: () => ({
      t: (
        key: string,
        params?: {
          balance?: string;
          currency?: string;
          originalId?: number;
          originalDetails?: string;
          initiatorName?: string;
        },
      ) =>
        key === 'balance'
          ? `${params?.currency} ${params?.balance}`
          : params?.initiatorName
            ? `${key} ${params.initiatorName}`
            : params?.originalId
              ? `${key} #${params.originalId} ${params.originalDetails}`
              : key,
    }),
    useNumberFormatter: () => (value: number) => value.toFixed(2),
    DateTimeDisplay: ({ date }: { date: string }) => <span>{date}</span>,
  }))()),
}));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: state.userId ? { id: state.userId } : undefined,
    hasPermission: () => state.canRefund,
  }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  BillingTransactionStatus: { PENDING: 'pending', COMPLETED: 'completed', FAILED: 'failed' },
  useGetBillingConfiguration: () => ({ data: state.configuration }),
  useGetBillingBalance: (...args: unknown[]) => {
    state.balanceQuery(...args);
    return { data: { value: state.balance }, isLoading: state.loading };
  },
  useGetBillingTransactions: (...args: unknown[]) => {
    state.transactionsQuery(...withoutPlaceholderData(args));
    if (state.transactionsFailure) return state.transactionsFailure;
    return state.transactionsLoading ? { data: undefined, isLoading: true } : { data: { data: state.transactions } };
  },
}));
vi.mock('./transactionDetailsModal', () => ({
  TransactionDetailsModal: ({
    userId,
    transactionId,
    isOpen,
    onClose,
  }: {
    userId: number;
    transactionId: number;
    isOpen: boolean;
    onClose: () => void;
  }) => {
    state.detailsUserIds.push(userId);
    return isOpen ? <button onClick={onClose}>Details #{transactionId}</button> : null;
  },
}));
vi.mock('./transactionDetailsModal/refund/RefundGate', () => ({
  RefundGate: ({ userId, transactionId, children }: { userId: number; transactionId: number; children: ReactNode }) => {
    state.refundUserIds.push(userId);
    state.refundTransactionIds.push(transactionId);
    return children;
  },
}));
vi.mock('./transactionDetailsModal/refund/RefundDrawer', () => ({
  RefundDrawer: ({ userId, transactionId, isOpen }: { userId: number; transactionId: number; isOpen: boolean }) => {
    useEffect(() => state.drawerMounted(), []);
    useEffect(() => {
      if (isOpen) state.refund(userId, transactionId);
    }, [isOpen, userId, transactionId]);
    return null;
  },
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => {
  vi.clearAllMocks();
  state.configuration = { currency: 'EUR', minorUnit: 2 };
  state.userId = 7;
  state.balance = 12345;
  state.loading = false;
  state.transactionsLoading = false;
  state.transactionsFailure = undefined;
  state.transactions = [];
  state.canRefund = true;
  state.refundUserIds = [];
  state.refundTransactionIds = [];
  state.detailsUserIds = [];
});
function open(props: Parameters<typeof SummaryCard>[0] = {}) {
  return render(
    <MemoryRouter>
      <SummaryCard {...props} />
    </MemoryRouter>,
  );
}
it('formats balance, renders empty transactions and scopes query requests', () => {
  open({ userId: 9, transactionsPerPage: 20 });
  expect(screen.getByText('EUR 123.45')).toBeTruthy();
  expect(screen.getByText('transactions.table.empty')).toBeTruthy();
  expect(state.balanceQuery).toHaveBeenCalledWith({ path: { userId: 9 } }, undefined, { enabled: true });
  expect(state.transactionsQuery).toHaveBeenCalledWith(
    { path: { userId: 9 }, query: { page: 1, limit: 20, sortBy: 'createdAt', sortDirection: 'desc' } },
    undefined,
    { enabled: true },
  );
});
it('disables fetching without a user or when the card is disabled', () => {
  state.userId = undefined;
  const view = open();
  expect(state.balanceQuery).toHaveBeenLastCalledWith({ path: { userId: 0 } }, undefined, { enabled: false });
  view.unmount();
  open({ userId: 9, isDisabled: true });
  expect(state.transactionsQuery).toHaveBeenLastCalledWith(
    { path: { userId: 9 }, query: { page: 1, limit: 5, sortBy: 'createdAt', sortDirection: 'desc' } },
    undefined,
    {
      enabled: false,
    },
  );
});
it('renders configuration and balance loading states', () => {
  state.configuration = undefined;
  const view = open();
  expect(screen.queryByText('title')).toBeNull();
  view.unmount();
  state.configuration = { currency: 'EUR', minorUnit: 2 };
  state.loading = true;
  open();
  expect(screen.queryByText('EUR 123.45')).toBeNull();
  expect(screen.getByText('title')).toBeTruthy();
});
it('labels usage, manual, top-up, missing originals and nested refunds and opens row details', () => {
  const warning = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const base = { amount: -123, status: 'completed', createdAt: '2026-09-01' };
  state.transactions = [
    { ...base, id: 1, resourceUsageId: 5 },
    { ...base, id: 2, initiatorId: 7, amount: 500, status: 'pending' },
    { ...base, id: 3, externalReference: 'sumup_topup_transaction:3', status: 'failed' },
    { ...base, id: 4, refundOfId: 1 },
    { ...base, id: 5, refundOfId: 4 },
    { ...base, id: 6, refundOfId: 999 },
    { ...base, id: 7, status: 'unknown' },
  ];
  open();
  const rows = screen.getAllByRole('row');
  expect(within(rows[1]).getByText('transactions.table.cells.details.resourceUsage')).toBeTruthy();
  expect(within(rows[2]).getByText('transactions.table.cells.details.manual')).toBeTruthy();
  expect(within(rows[2]).getByText('+5')).toBeTruthy();
  expect(within(rows[3]).getByText('transactions.table.cells.details.sumup:topup')).toBeTruthy();
  expect(
    within(rows[5]).getByText(
      'transactions.table.cells.details.refund #4 transactions.table.cells.details.refund #1 transactions.table.cells.details.resourceUsage',
    ),
  ).toBeTruthy();
  expect(within(rows[6]).getByText('transactions.table.cells.details.refund #999')).toBeTruthy();
  expect(within(rows[7]).getByText('transactions.table.cells.details.unknown')).toBeTruthy();
  expect(warning).toHaveBeenCalled();
  fireEvent.click(rows[1]);
  expect(screen.getByRole('button', { name: 'Details #1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Details #1' }));
  expect(screen.queryByRole('button', { name: 'Details #1' })).toBeNull();
});

it('names the initiator of a manual transaction by display name', () => {
  state.transactions = [
    {
      id: 1,
      amount: 500,
      status: 'completed',
      createdAt: '2026-09-01',
      initiatorId: 3,
      initiator: { id: 3, username: 'ada', firstName: 'Ada', lastName: 'Lovelace' },
    },
  ];
  open();
  expect(screen.getByText('transactions.table.cells.details.manual Ada Lovelace')).toBeTruthy();
});

it('preserves every minor currency unit in settled transaction rows and balances', () => {
  state.balance = Number.MAX_SAFE_INTEGER;
  state.transactions = [
    { id: 1, amount: -Number.MAX_SAFE_INTEGER, status: 'completed', createdAt: '2026-09-01', resourceUsageId: 5 },
  ];
  open();
  expect(screen.getByText('EUR 90,071,992,547,409.91')).toBeTruthy();
  expect(screen.getByText('-90,071,992,547,409.91')).toBeTruthy();
});

it('opens the refund drawer from the row actions without opening the details', async () => {
  state.transactions = [{ id: 1, amount: -123, status: 'completed', createdAt: '2026-09-01', resourceUsageId: 5 }];
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Actions for #1' }));
  await userEvent.click(
    within(screen.getByRole('menu')).getByRole('menuitem', { name: 'transactions.table.actions.refund' }),
  );
  expect(state.refund).toHaveBeenCalledWith(7, 1);
  expect(screen.queryByRole('button', { name: 'Details #1' })).toBeNull();
});
it('opens a new refund drawer for another transaction, so nothing of the previous one is left in it', async () => {
  const base = { amount: 500, status: 'completed', createdAt: '2026-09-01', initiatorId: 7 };
  state.transactions = [
    { ...base, id: 1 },
    { ...base, id: 2 },
  ];
  open();
  for (const id of [1, 2]) {
    await userEvent.click(screen.getByRole('button', { name: `Actions for #${id}` }));
    await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem'));
  }
  expect(state.refund).toHaveBeenLastCalledWith(7, 2);
  expect(state.drawerMounted).toHaveBeenCalledTimes(2);
});
it('offers a refund only for completed transactions', () => {
  state.transactions = [
    { id: 1, amount: 500, status: 'pending', createdAt: '2026-09-01', initiatorId: 7 },
    { id: 2, amount: 500, status: 'failed', createdAt: '2026-09-02', initiatorId: 7 },
    { id: 3, amount: 500, status: 'completed', createdAt: '2026-09-03', initiatorId: 7 },
  ];
  open();
  expect(screen.getAllByRole('button', { name: /^Actions for/ })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Actions for #3' })).toBeTruthy();
  // The other rows have no gate, which would load each transaction.
  expect(new Set(state.refundTransactionIds)).toEqual(new Set([3]));
});
it('has no actions column for a member who may not refund', () => {
  state.canRefund = false;
  state.transactions = [{ id: 3, amount: 500, status: 'completed', createdAt: '2026-09-03', initiatorId: 7 }];
  open();
  // ID, date, status, details and amount.
  expect(screen.getAllByRole('columnheader')).toHaveLength(5);
  expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
  expect(state.refundTransactionIds).toEqual([]);
});
it("hands the selected user to the refund drawer and details of a billing manager's view", async () => {
  // The signed-in billing manager is 7; Billing administration shows user 42.
  state.transactions = [
    { id: 1, amount: 500, status: 'completed', createdAt: '2026-09-01', initiatorId: 7 },
    { id: 2, amount: -123, status: 'completed', createdAt: '2026-09-02', resourceUsageId: 5 },
  ];
  open({ userId: 42 });

  expect(new Set(state.refundUserIds)).toEqual(new Set([42]));
  await userEvent.click(screen.getByRole('button', { name: 'Actions for #2' }));
  await userEvent.click(
    within(screen.getByRole('menu')).getByRole('menuitem', { name: 'transactions.table.actions.refund' }),
  );
  expect(state.refund).toHaveBeenCalledWith(42, 2);

  fireEvent.click(screen.getAllByRole('row')[1]);
  expect(screen.getByRole('button', { name: 'Details #1' })).toBeTruthy();
  expect(new Set(state.detailsUserIds)).toEqual(new Set([42]));
});
it('shows a spinner instead of the empty state while the transactions load', () => {
  state.transactionsLoading = true;
  open();
  expect(screen.getByLabelText('transactions.table.loading')).toBeTruthy();
  expect(screen.queryByText('transactions.table.empty')).toBeNull();
});

it('shows that the transactions could not be loaded, with a retry', () => {
  const failure = failedQuery();
  state.transactionsFailure = failure;
  open();
  expect(screen.getByText('transactions.loadError')).toBeTruthy();
  expect(screen.queryByText('transactions.table.empty')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
});
