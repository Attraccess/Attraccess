import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InterruptionCard } from './InterruptionCard';

const state = vi.hoisted(() => ({
  query: {} as object,
  save: vi.fn(),
  refetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetInterruption: () => ({ ...state.query, refetch: state.refetch }),
  useDevicesSaveInterruption: () => ({ mutateAsync: state.save, isPending: false }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));

const text = (en: string, de: string) => ({ en, de });
const main = { part: 'main', partName: text('Main', 'Haupt') };
const second = { part: 'l2', partName: text('Socket 2', 'Steckdose 2') };
const nothing = { isRestorable: true, mode: 'restore', states: [], lastRestore: null };
const show = (data: object | null = nothing, error: Error | null = null) => {
  state.query = { data: data ?? undefined, error };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <InterruptionCard device={{ provider: 'shelly', id: 's-1' }} />
    </QueryClientProvider>,
  );
};
const card = (name: RegExp) => screen.getByRole('option', { name });

beforeEach(() => {
  for (const mock of [state.save, state.refetch, state.success, state.error]) mock.mockReset();
  state.save.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

it('saves another choice, and warns that a machine can start only while it can', async () => {
  show();
  expect(screen.getByRole('heading', { level: 2, name: 'After an interruption' })).toBeInTheDocument();
  expect(card(/Restore the last state/)).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText(/a machine can start by itself/)).toBeInTheDocument();
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  await userEvent.click(card(/Only switch off/));
  expect(screen.queryByText(/a machine can start by itself/)).toBeNull();
  expect(screen.getByText(/Protect people with the safety devices/)).toBeInTheDocument();
  await userEvent.click(save);
  expect(state.save).toHaveBeenCalledWith({
    path: { provider: 'shelly', deviceId: 's-1' },
    body: { mode: 'off' },
  });
  await waitFor(() => expect(state.success).toHaveBeenCalledWith({ title: 'Setting saved' }));
});

it('keeps the choice when it could not be saved', async () => {
  state.save.mockRejectedValue(new Error('offline'));
  show();
  await userEvent.click(card(/Do nothing/));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  expect(card(/Do nothing/)).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it('shows what is remembered of each part and what came of the last restore, in German', () => {
  useTranslationState.setState({ language: 'de' });
  const kind = { type: null, unit: null, options: [] };
  show({
    ...nothing,
    states: [
      { ...main, ...kind, state: 'on', name: text('On', 'Eingeschaltet'), type: 'boolean', value: false },
      { ...second, ...kind, state: 'level', name: text('Level', 'Helligkeit'), type: 'number', unit: '%', value: 40 },
      { ...second, ...kind, state: 'color', name: text('Set color', 'Farbe einstellen'), value: '#ff0000' },
      { ...second, ...kind, state: 'relay', name: text('Switch on', 'Einschalten'), value: true },
    ],
    lastRestore: {
      at: '2026-05-04T10:00:00.000Z',
      results: [{ ...second, action: 'off', name: text('Switch off', 'Ausschalten'), outcome: 'unconfirmed' }],
    },
  });
  const remembered = screen.getByRole('heading', { name: 'Zuletzt von Flows eingestellt' })
    .parentElement as HTMLElement;
  expect(
    within(remembered)
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent),
  ).toEqual([
    'EingeschaltetAus',
    'Steckdose 2, Helligkeit40 %',
    'Steckdose 2, Farbe einstellen#ff0000',
    'Steckdose 2, Einschalten',
  ]);
  const last = screen.getByRole('heading', { name: /^Zuletzt wiederhergestellt am .*2026/ })
    .parentElement as HTMLElement;
  expect(within(last).getByRole('listitem')).toHaveTextContent('Steckdose 2, AusschaltenNicht bestätigt');
});

it('says when nothing is remembered yet', () => {
  show();
  expect(screen.getByText(/Nothing yet/)).toBeInTheDocument();
  expect(screen.queryByText(/Last restored/)).toBeNull();
});

it('is not there for a device with nothing to restore, or before that is known', () => {
  expect(show({ ...nothing, isRestorable: false }).container).toBeEmptyDOMElement();
  cleanup();
  expect(show(null).container).toBeEmptyDOMElement();
});

it('offers to try again when it cannot be loaded', async () => {
  show(null, new Error('offline'));
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(state.refetch).toHaveBeenCalled();
});
