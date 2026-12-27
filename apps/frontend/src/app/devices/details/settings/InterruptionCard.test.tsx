import '@testing-library/jest-dom/vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { UseDevicesGetInterruptionKeyFn } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InterruptionCard } from './InterruptionCard';

const state = vi.hoisted(() => ({
  query: {} as object,
  save: vi.fn(),
  isSaving: false,
  refetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetInterruption: () => ({ ...state.query, refetch: state.refetch }),
  useDevicesSaveInterruption: () => ({ mutateAsync: state.save, isPending: state.isSaving }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));

const text = (en: string, de: string) => ({ en, de });
const main = { part: 'main', partName: text('Main', 'Haupt') };
const second = { part: 'l2', partName: text('Socket 2', 'Steckdose 2') };
const nothing = { isRestorable: true, mode: 'restore', states: [], lastRestore: null };
let queryClient: QueryClient;
const show = (data: object | null = nothing, error: Error | null = null) => {
  state.query = { data: data ?? undefined, error };
  queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <InterruptionCard device={{ provider: 'shelly', id: 's-1' }} />
    </QueryClientProvider>,
  );
};
const card = (name: RegExp) => screen.getByRole('option', { name });

beforeEach(() => {
  for (const mock of [state.save, state.refetch, state.success, state.error]) mock.mockReset();
  state.save.mockResolvedValue({ ...nothing, mode: 'off' });
  state.isSaving = false;
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

it('saves another choice and keeps the answer, so nothing has to be loaded again to show it', async () => {
  show();
  expect(screen.getByRole('heading', { level: 2, name: 'After an interruption' })).toBeInTheDocument();
  expect(card(/Restore the last state/)).toHaveAttribute('aria-selected', 'true');
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  await userEvent.click(card(/Only switch off/));
  await userEvent.click(save);
  expect(state.save).toHaveBeenCalledWith({
    path: { provider: 'shelly', deviceId: 's-1' },
    body: { mode: 'off' },
  });
  await waitFor(() => expect(state.success).toHaveBeenCalledWith({ title: 'Setting saved' }));
  const key = UseDevicesGetInterruptionKeyFn({ path: { provider: 'shelly', deviceId: 's-1' } });
  expect(queryClient.getQueryData(key)).toEqual({ ...nothing, mode: 'off' });
});

it.each([
  [/Restore the last state/, /a machine can start by itself.*Restoring takes a moment/],
  [/Only switch off/, /itself may switch on again.*only once it is connected again/],
  [/Do nothing/, /itself may switch on again.*does not switch it off/],
])('warns of what can happen with %s', async (choice, warning) => {
  show();
  await userEvent.click(card(choice));
  expect(screen.getByText('Not a safety function')).toBeInTheDocument();
  const text = screen.getByText(/Protect people with the safety devices/);
  expect(text).toHaveTextContent(warning);
});

it('takes no other choice while it saves', () => {
  state.isSaving = true;
  show();
  for (const option of screen.getAllByRole('option')) expect(option).toHaveAttribute('aria-disabled', 'true');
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

it('shows below the choice what is remembered of each part and what came of the last restore, in German', () => {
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
    'Steckdose 2, EinschaltenEin',
  ]);
  const last = screen.getByRole('heading', { name: /^Letzter Versuch, den Zustand wiederherzustellen: .*2026/ })
    .parentElement as HTMLElement;
  expect(within(last).getByRole('listitem')).toHaveTextContent('Steckdose 2, AusschaltenNicht bestätigt');
  const save = screen.getByRole('button', { name: 'Speichern' });
  expect(save.compareDocumentPosition(remembered)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

it('says when nothing is remembered yet', () => {
  show();
  expect(screen.getByText(/Nothing yet/)).toBeInTheDocument();
  expect(screen.queryByText(/Last attempt/)).toBeNull();
});

it('is not there for a device with nothing to restore, or before that is known', () => {
  expect(show({ ...nothing, isRestorable: false }).container).toBeEmptyDOMElement();
  cleanup();
  expect(show(null).container).toBeEmptyDOMElement();
});

it('says why it cannot be loaded, and offers to try again', async () => {
  show(null, new Error('offline'));
  expect(screen.getByText('offline')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(state.refetch).toHaveBeenCalled();
});
