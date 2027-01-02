import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SumUpReadersPairing } from './index';

const state = vi.hoisted(() => ({ pair: vi.fn(), options: undefined as undefined | { onSettled: () => void } }));

vi.mock('@attraccess/react-query-client', () => ({
  useGetSumUpReadersKey: 'sumup-readers',
  usePairSumUpReader: (_key: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.pair, isPending: false };
  },
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../../../../../../components/toastProvider', () => ({ useToastMessage: () => ({}) }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it('pairs on Enter without reloading the page, once while the request runs', () => {
  render(<SumUpReadersPairing>{(open) => <button onClick={open}>Open</button>}</SumUpReadersPairing>);
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  const name = screen.getByRole('textbox', { name: /name/i });
  // False: the submit event was default-prevented.
  const pressEnter = () => fireEvent.submit(name.closest('form') as HTMLFormElement);

  expect(pressEnter()).toBe(false);
  expect(state.pair).not.toHaveBeenCalled();

  fireEvent.change(document.querySelector('input[type="password"]') as HTMLInputElement, {
    target: { value: 'ABCD1234' },
  });
  fireEvent.change(name, { target: { value: 'Front desk' } });
  expect(pressEnter()).toBe(false);
  expect(pressEnter()).toBe(false);
  expect(state.pair).toHaveBeenCalledExactlyOnceWith({ body: { pairingCode: 'ABCD1234', name: 'Front desk' } });

  act(() => state.options?.onSettled());
  expect(pressEnter()).toBe(false);
  expect(state.pair).toHaveBeenCalledTimes(2);
});
