import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceSelector } from './ResourceSelector';
import { useTranslationState } from '../../i18n';
const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('@attraccess/react-query-client', () => ({ useGetAllResources: mocks.query }));
beforeEach(() => {
  useTranslationState.setState({ language: 'en' });
  mocks.query.mockReturnValue({
    isLoading: false,
    data: {
      data: [
        { id: 1, name: 'Laser' },
        { id: 2, name: 'Printer' },
      ],
    },
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it('searches resources and reports selected IDs', async () => {
  const user = userEvent.setup();
  const selected = vi.fn();
  render(<ResourceSelector selection={[]} onSelectionChange={selected} />);
  await user.type(screen.getByRole('textbox', { name: 'Search resources' }), 'Laser');
  expect(mocks.query).toHaveBeenLastCalledWith({ query: { limit: 15, page: 1, search: 'Laser' } });
  await user.click(screen.getByRole('row', { name: 'Laser' }));
  expect(selected).toHaveBeenLastCalledWith([1]);
});
it('names its grid for screen readers', () => {
  render(<ResourceSelector selection={[]} onSelectionChange={vi.fn()} />);
  expect(screen.getByRole('grid', { name: 'Resources' })).toBeInTheDocument();
});

it('renders an empty loading result safely in single-selection mode', () => {
  mocks.query.mockReturnValue({ isLoading: true, data: undefined });
  render(<ResourceSelector selection={[]} onSelectionChange={vi.fn()} multiple={false} />);
  expect(screen.getByRole('textbox', { name: 'Search resources' })).toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Resources' })).not.toBeInTheDocument();
});
it('keeps selections hidden by the search when the header checkbox selects or clears the visible rows', async () => {
  const user = userEvent.setup();
  const selected = vi.fn();
  const { rerender } = render(<ResourceSelector selection={[7]} onSelectionChange={selected} />);
  const header = screen.getAllByRole('checkbox')[0];
  await user.click(header);
  expect(selected).toHaveBeenLastCalledWith([7, 1, 2]);
  rerender(<ResourceSelector selection={[7, 1, 2]} onSelectionChange={selected} />);
  await user.click(screen.getAllByRole('checkbox')[0]);
  expect(selected).toHaveBeenLastCalledWith([7]);
});
it('clears the whole selection, including a resource the list does not show', async () => {
  const user = userEvent.setup();
  const selected = vi.fn();
  const { rerender } = render(<ResourceSelector selection={[7]} onSelectionChange={selected} />);
  await user.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(selected).toHaveBeenLastCalledWith([]);
  rerender(<ResourceSelector selection={[]} onSelectionChange={selected} />);
  expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument();
});
