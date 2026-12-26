// The refund drawer with the real query client: what happens while a refund is still pending.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { client } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RefundDrawer } from './RefundDrawer';

const toast = vi.hoisted(() => ({ success: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('../../../../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));

const baseUrl = client.getConfig().baseUrl;
const refunds: { transactionId: string; answer: (response: Response) => void }[] = [];
const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  refunds.length = 0;
  client.setConfig({ baseUrl: 'http://localhost' });
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (request.method === 'POST') {
      const transactionId = /transactions\/(\d+)/.exec(path)?.[1] ?? '';
      return new Promise<Response>((resolve) => refunds.push({ transactionId, answer: resolve }));
    }
    return path.endsWith('/configuration')
      ? json({ currency: 'EUR', minorUnit: 2 })
      : json({ id: 7, userId: 42, amount: 1000, status: 'completed', refundableAmount: 1000 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  client.setConfig({ baseUrl });
});

/** Like the transaction list: one drawer, for the row it was opened from. */
function List() {
  const [target, setTarget] = useState(7);
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      {[7, 8].map((id) => (
        <button
          key={id}
          onClick={() => {
            setTarget(id);
            setOpen(true);
          }}
        >
          Open {id}
        </button>
      ))}
      <button onClick={() => setOpen(false)}>Close</button>
      <RefundDrawer key={target} isOpen={isOpen} onOpenChange={setOpen} userId={42} transactionId={target} />
    </>
  );
}
function renderList() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <List />
    </QueryClientProvider>,
  );
}
const amount = () => screen.getByRole('textbox', { name: 'Amount' });
const submit = () => fireEvent.submit(amount().closest('form') as HTMLFormElement);
async function openDrawer(id: number) {
  fireEvent.click(screen.getByText(`Open ${id}`));
  await waitFor(() => expect(amount()).toHaveValue('10.00'));
}
async function closeDrawer() {
  fireEvent.click(screen.getByText('Close'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}
async function startRefund(id: number, text: string) {
  await openDrawer(id);
  fireEvent.change(amount(), { target: { value: text } });
  submit();
  await waitFor(() => expect(refunds).toHaveLength(1));
}

it('sends no second refund of a transaction from a drawer opened again while the first is pending', async () => {
  renderList();
  await startRefund(7, '3');
  await closeDrawer();
  await openDrawer(7);
  submit();
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(refunds).toHaveLength(1);

  await act(async () => refunds[0].answer(json({ message: 'refused' }, 400)));
  await waitFor(() => expect(toast.apiError).toHaveBeenCalledOnce());
  submit();
  await waitFor(() => expect(refunds).toHaveLength(2));
});

it('closes the drawer that sent the refund', async () => {
  renderList();
  await startRefund(7, '3');
  await act(async () => refunds[0].answer(json({ id: 9 })));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(toast.success).toHaveBeenCalledOnce();
});

it.each([
  ['the same transaction', 7],
  ['another transaction', 8],
])('keeps a drawer opened for %s, and its amount, when the refund answers late', async (_case, next) => {
  renderList();
  await startRefund(7, '3');
  await closeDrawer();
  await openDrawer(next);
  fireEvent.change(amount(), { target: { value: '2' } });
  await act(async () => refunds[0].answer(json({ id: 9 })));
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(amount()).toHaveValue('2');
});
