import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SumUpReadersCard } from './index';

import { failedQuery, retryingQuery } from '../../../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  enabled: true,
  query: undefined as object | undefined,
  remove: vi.fn(),
  options: undefined as undefined | { onSuccess?: () => void; onError?: (error: Error) => void },
  invalidate: vi.fn(),
  apiError: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetSumUpConfiguration: () => ({ data: { enabled: state.enabled } }),
  useGetSumUpReaders: () =>
    state.query ?? { data: [{ id: 'rdr-1', name: 'Front desk', device: { model: 'solo' }, status: 'paired' }] },
  useGetSumUpReadersKey: 'sumup-readers',
  useRemoveSumUpReader: (_key: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutateAsync: state.remove };
  },
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => ({ apiError: state.apiError }) }));
vi.mock('./pairing', () => ({ SumUpReadersPairing: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  state.enabled = true;
  state.query = undefined;
  state.remove.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('renders nothing while SumUp is disabled', () => {
  state.enabled = false;
  const { container } = render(<SumUpReadersCard />, { wrapper: MemoryRouter });
  expect(container).toBeEmptyDOMElement();
});

it('removes a reader after confirmation and refreshes the list', async () => {
  render(<SumUpReadersCard />, { wrapper: MemoryRouter });
  await userEvent.click(screen.getByRole('button', { name: 'Actions for Front desk' }));
  await userEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete card reader Front desk?' });
  expect(state.remove).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { readerId: 'rdr-1' } });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

  act(() => state.options?.onSuccess?.());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['sumup-readers'] });
  const error = new Error('Refused');
  act(() => state.options?.onError?.(error));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error, baseTranslationKey: 'api' }));
});

it('shows that the readers could not be loaded, with a retry', async () => {
  const failure = failedQuery();
  state.query = failure;
  render(<SumUpReadersCard />, { wrapper: MemoryRouter });
  expect(screen.getByText('Could not load the entries')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
  expect(screen.queryByText(/may be out of date/)).toBeNull();
});

it('keeps the readers after a failed refresh and says that they are not current', () => {
  state.query = failedQuery({
    data: [{ id: 'rdr-1', name: 'Front desk', device: { model: 'solo' }, status: 'paired' }],
  });
  render(<SumUpReadersCard />, { wrapper: MemoryRouter });
  expect(screen.getByText('Front desk')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(/may be out of date/);
  expect(screen.queryByText('Could not load the entries')).toBeNull();
});

it('keeps the error while a poll fetches again', () => {
  state.query = failedQuery();
  const view = render(<SumUpReadersCard />, { wrapper: MemoryRouter });
  state.query = retryingQuery();
  view.rerender(<SumUpReadersCard />);
  expect(screen.getByText('Could not load the entries')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry' })).toHaveAttribute('data-pending', 'true');
});
