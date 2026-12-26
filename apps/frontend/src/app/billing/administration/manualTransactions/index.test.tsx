import { act, cleanup, fireEvent, render as renderUI, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ManualTransactionsCard } from './index';

type Variables = { path: { userId: number }; body: { amount: number } };
const state = vi.hoisted(() => ({
  pending: false,
  mutate: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  apiError: vi.fn(),
  callbacks: {} as {
    onSuccess: (transaction: unknown, variables: Variables) => void;
    onError: (error: Error, variables: Variables) => void;
  },
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { currency: 'EUR', minorUnit: 2 } }),
  useCreateManualTransaction: (_mutationKey: unknown, callbacks: typeof state.callbacks) => {
    state.callbacks = callbacks;
    return { mutate: state.mutate, isPending: state.pending };
  },
  useGetBillingTransactionsKey: 'transactions',
  UseGetBillingBalanceKeyFn: (input: unknown) => ['balance', input],
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.pending = false;
});
afterEach(cleanup);

const input = () => screen.getByRole('textbox', { name: 'Amount' });
const button = () => screen.getByRole('button', { name: 'Create Transaction' });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const booked = (amount: number, userId = 42): Variables => ({ path: { userId }, body: { amount } });

it.each(['', '0', '0.001', '-0'])('books nothing for the amount "%s"', (value) => {
  render(<ManualTransactionsCard userId={42} />);
  type(value);
  expect(button()).toBeDisabled();
  fireEvent.click(button());
  expect(state.mutate).not.toHaveBeenCalled();
});

it.each([
  ['5', 500],
  ['-5,50', -550],
])('books %s on the first click after typing it', async (value, amount) => {
  render(<ManualTransactionsCard userId={42} />);
  await userEvent.clear(input());
  await userEvent.type(input(), value);
  await userEvent.click(button());
  expect(state.mutate).toHaveBeenCalledExactlyOnceWith(booked(amount));
});

it('sends one request for a double click or double Enter', async () => {
  render(<ManualTransactionsCard userId={42} />);
  type('5');
  // The mocked mutation never turns pending, like the render between a double click's two presses.
  await userEvent.dblClick(button());
  await userEvent.keyboard('{Enter}{Enter} ');
  expect(state.mutate).toHaveBeenCalledOnce();
});

it('ignores a second press that arrives after the booking succeeded, then books the next amount', async () => {
  render(<ManualTransactionsCard userId={42} />);
  type('5');
  fireEvent.click(button());
  act(() => {
    state.callbacks.onSuccess({}, booked(500));
    // Before the reset amount is rendered: the button still has the old one.
    fireEvent.click(button());
  });
  expect(input()).toHaveValue('0');
  expect(button()).toBeDisabled();
  expect(state.mutate).toHaveBeenCalledOnce();

  type('7');
  fireEvent.click(button());
  expect(state.mutate).toHaveBeenLastCalledWith(booked(700));
});

it('keeps the amount after a refusal, reloads and can book again', () => {
  render(<ManualTransactionsCard userId={42} />);
  type('-5');
  fireEvent.click(button());
  const error = new Error('Insufficient balance');
  act(() => state.callbacks.onError(error, booked(-500)));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['transactions'] });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['balance', { path: { userId: 42 } }] });
  expect(input()).toHaveValue('-5');
  fireEvent.click(button());
  expect(state.mutate).toHaveBeenCalledTimes(2);
});

it.each([
  ['booking', () => state.callbacks.onSuccess({}, booked(500))],
  ['refusal', () => state.callbacks.onError(new Error('Insufficient balance'), booked(500))],
])('reloads the balance of the user the booking was made for after a %s', (_case, answer) => {
  const view = render(<ManualTransactionsCard userId={42} />);
  type('5');
  fireEvent.click(button());
  view.rerender(<ManualTransactionsCard userId={43} />);
  act(answer);
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['balance', { path: { userId: 42 } }] });
});

it('replaces the "0" when a charge is typed, without an error on the way', async () => {
  render(<ManualTransactionsCard userId={42} />);
  // Not tab(), which selects the text by itself.
  act(() => input().focus());
  await userEvent.keyboard('-');
  expect(input()).not.toBeInvalid();
  await userEvent.keyboard('5');
  expect(input()).toHaveValue('-5');
  await userEvent.click(button());
  expect(state.mutate).toHaveBeenCalledExactlyOnceWith(booked(-500));
});

it('keeps an amount typed while the booking was pending, and books it', () => {
  const view = render(<ManualTransactionsCard userId={42} />);
  type('11');
  fireEvent.click(button());
  state.pending = true;
  view.rerender(<ManualTransactionsCard userId={42} />);
  type('2');
  state.pending = false;
  view.rerender(<ManualTransactionsCard userId={42} />);
  act(() => state.callbacks.onSuccess({}, booked(1100)));
  expect(input()).toHaveValue('2');

  // The next key lands behind the typed text, not behind a reset "0".
  type('25');
  fireEvent.click(button());
  expect(state.mutate).toHaveBeenLastCalledWith(booked(2500));
});

it('does not send again while a booking is pending, even for a changed amount', () => {
  const view = render(<ManualTransactionsCard userId={42} />);
  type('5');
  fireEvent.click(button());
  state.pending = true;
  view.rerender(<ManualTransactionsCard userId={42} />);
  type('6');
  fireEvent.click(screen.getByRole('button'));
  expect(state.mutate).toHaveBeenCalledOnce();
});

function render(ui: ReactElement) {
  return renderUI(ui, { wrapper: MemoryRouter });
}
