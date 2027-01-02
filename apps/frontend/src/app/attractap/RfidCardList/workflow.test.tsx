import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RfidCardList } from './index';
const state = vi.hoisted(() => ({
  reset: vi.fn(),
  enroll: vi.fn(),
  toggle: vi.fn(),
  invalidate: vi.fn(),
  licensed: true,
  cardsQuery: vi.fn(),
  toastError: vi.fn(),
  licenseToast: vi.fn(),
  cardsError: null as unknown,
  cardsLoaded: false,
  cardsLoading: false,
  refetchCards: vi.fn(),
  enrollFails: null as unknown,
  resetFails: null as unknown,
  deleteUidOnly: vi.fn(),
  deleteUidOnlyFails: null as unknown,
  toggleFails: null as unknown,
  allowUidOnlyCards: false,
  settingsLoaded: true,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetAllCards: (params: unknown) => {
    state.cardsQuery(params);
    if (state.cardsLoading) return { data: undefined, error: null, isLoading: true };
    if (state.cardsError && !state.cardsLoaded)
      return { data: undefined, error: state.cardsError, refetch: state.refetchCards };
    return {
      error: state.cardsError,
      data: [
        { id: 7, uid: 'AA-BB', isActive: true, createdAt: '2026-09-01T10:00:00Z', lastSeen: '2026-09-02T10:00:00Z' },
        { id: 8, uid: 'CC-DD', isActive: false },
        { id: 9, uid: 'EE-FF', isActive: true, type: 'uid-only' },
      ],
    };
  },
  useResetNfcCard: (_mutationKey: unknown, options: { onSuccess: () => void; onError: (error: unknown) => void }) => ({
    mutate: (data: unknown) => {
      state.reset(data);
      if (state.resetFails) options.onError(state.resetFails);
    },
  }),
  useEnrollNfcCard: (_mutationKey: unknown, options: { onSuccess: () => void; onError: (error: unknown) => void }) => ({
    mutate: (data: unknown) => {
      state.enroll(data);
      if (state.enrollFails) options.onError(state.enrollFails);
      else options.onSuccess();
    },
  }),
  useToggleCardActive: (
    _mutationKey: unknown,
    options: { onSuccess: () => void; onError: (error: unknown) => void },
  ) => ({
    mutateAsync: async (data: unknown) => {
      state.toggle(data);
      if (state.toggleFails) options.onError(state.toggleFails);
      else options.onSuccess();
    },
  }),
  useDeleteUidOnlyCard: (
    _mutationKey: unknown,
    options: { onSuccess: () => void; onError: (error: unknown) => void },
  ) => ({
    mutateAsync: async (data: unknown) => {
      state.deleteUidOnly(data);
      if (state.deleteUidOnlyFails) options.onError(state.deleteUidOnlyFails);
      else options.onSuccess();
    },
  }),
  useGetCardWriterSettings: () => ({
    data: state.settingsLoaded ? { mode: 'all', readerIds: [], allowUidOnlyCards: state.allowUidOnlyCards } : undefined,
  }),
  UseGetAllCardsKeyFn: () => ['cards'],
  useGetOneUserById: () => ({ data: undefined }),
  useGetLicenseInformation: () => ({ data: { valid: true, modules: state.licensed ? ['attractap'] : [] } }),
}));
vi.mock('../AttractapSelect', () => ({
  AttractapSelect: ({
    label,
    selection,
    onSelectionChange,
  }: {
    label: string;
    selection: number | null;
    onSelectionChange: (value: number | null) => void;
  }) => (
    <select
      aria-label={label}
      value={selection ?? ''}
      onChange={(event) => onSelectionChange(event.target.value ? Number(event.target.value) : null)}
    >
      <option value="">Choose</option>
      <option value="4">Reader 4</option>
    </select>
  ),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
// Resolve API error toasts the way ToastProvider does, so the test sees the text a user reads.
vi.mock('../../../components/toastProvider', async () => {
  const { getLicenseRefusal, getTranslationKeyForApiError } = await import('../../../utils/apiError');
  // Stable like the real hook, so effects depending on it only run when their error changes.
  const toast = {
    error: state.toastError,
    licenseRefusal: (error: unknown) => {
      const refusal = getLicenseRefusal(error);
      if (refusal) state.licenseToast(refusal);
      return refusal !== null;
    },
    apiError: (props: Parameters<typeof getTranslationKeyForApiError>[0]) => {
      const { key, errorMessage } = getTranslationKeyForApiError(props);
      state.toastError({
        title: props.t(key + '.title'),
        description: props.t(key + '.description', { error: errorMessage }),
      });
    },
  };
  return { useToastMessage: () => toast };
});
vi.mock('../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({
    refusal,
    title,
    backTo,
  }: {
    refusal: { code: string; modules: string[] };
    title?: string;
    backTo?: string;
  }) => (
    <div data-testid="not-licensed" data-back-to={backTo}>
      {title}: {refusal.code} {refusal.modules.join()}
    </div>
  ),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
beforeEach(() => {
  vi.clearAllMocks();
  state.licensed = true;
  state.cardsError = null;
  state.cardsLoaded = false;
  state.cardsLoading = false;
  state.enrollFails = null;
  state.resetFails = null;
  state.deleteUidOnlyFails = null;
  state.toggleFails = null;
  state.allowUidOnlyCards = false;
  state.settingsLoaded = true;
});
afterEach(cleanup);
const openRowMenu = async (uid: string) => {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${uid}` }));
  return screen.getByRole('menu');
};
it('renders card identities and requires a reader before deleting a card', async () => {
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  expect(screen.getByText('AA-BB')).toBeInTheDocument();
  expect(screen.getByText('CC-DD')).toBeInTheDocument();
  expect(within(screen.getByText('AA-BB').closest('tr') as HTMLElement).getByText('Active')).toBeInTheDocument();
  expect(within(screen.getByText('CC-DD').closest('tr') as HTMLElement).getByText('Inactive')).toBeInTheDocument();
  await userEvent.click(within(await openRowMenu('AA-BB')).getByRole('menuitem', { name: 'Delete' }));
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Select Attractap' }), { target: { value: '4' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(state.reset).toHaveBeenCalledWith({ body: { readerId: 4, cardId: 7 } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
it.each([
  { uid: 'AA-BB', action: 'Deactivate', id: 7, active: false },
  { uid: 'CC-DD', action: 'Activate', id: 8, active: true },
])('confirms $action for the correct card', async ({ uid, action, id, active }) => {
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  const menu = await openRowMenu(uid);
  expect(
    within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent),
  ).toEqual([action, 'Delete']);
  await userEvent.click(within(menu).getByRole('menuitem', { name: action }));
  const dialog = await screen.findByRole('alertdialog');
  expect(state.toggle).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: action }));
  expect(state.toggle).toHaveBeenCalledWith({ path: { id }, body: { active } });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['cards'] });
});
it('shows the translated API error when a card cannot be activated', async () => {
  state.toggleFails = { message: 'Bad Request', body: { message: 'CARD_OWNER_DELETED' } };
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  await userEvent.click(within(await openRowMenu('CC-DD')).getByRole('menuitem', { name: 'Activate' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Activate' }));
  expect(state.toastError).toHaveBeenCalledWith({
    title: 'Card owner deleted',
    description: 'This card belongs to a deleted user and cannot be reset or activated.',
  });
});

it('enrolls on the selected reader', () => {
  const view = render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Enroll RFID Card' }));
  expect(screen.getByRole('button', { name: 'Enroll' })).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enroll' }));
  expect(state.enroll).toHaveBeenCalledWith({ body: { readerId: 4 } });
  expect(screen.queryByRole('dialog')).toBeNull();
  view.unmount();
});

it.each([
  [undefined, 'RFID Cards:', undefined],
  [23, 'RFID Cards — #23:', '/users/23'],
])('explains a missing attractap module and sends no card request (user %s)', (userId, title, backTo) => {
  state.licensed = false;
  render(
    <MemoryRouter>
      <RfidCardList userId={userId} />
    </MemoryRouter>,
  );
  expect(screen.getByTestId('not-licensed')).toHaveTextContent(`${title} LICENSE_MODULE_MISSING attractap`);
  if (backTo) expect(screen.getByTestId('not-licensed')).toHaveAttribute('data-back-to', backTo);
  else expect(screen.getByTestId('not-licensed')).not.toHaveAttribute('data-back-to');
  expect(screen.queryByRole('grid')).toBeNull();
  expect(state.cardsQuery).not.toHaveBeenCalled();
});

it('lists and enrolls cards for the selected user instead of the acting admin', () => {
  render(
    <MemoryRouter>
      <RfidCardList userId={23} />
    </MemoryRouter>,
  );
  expect(state.cardsQuery).toHaveBeenCalledWith({ query: { userId: 23 } });
  expect(screen.getByRole('heading', { name: 'RFID Cards — #23' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Enroll RFID Card' }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enroll' }));
  expect(state.enroll).toHaveBeenCalledWith({ body: { readerId: 4, userId: 23 } });
});

it.each([
  ['READER_OFFLINE', 'Attractap not connected'],
  ['READER_BUSY', 'Attractap busy'],
  ['READER_FIRMWARE_UPDATE_REQUIRED', 'Firmware update required'],
  ['READER_NOT_ALLOWED_TO_WRITE_CARDS', 'Attractap not allowed'],
])('tells the user why the reader refused (%s) in their language, not the raw code', (code, title) => {
  state.enrollFails = Object.assign(new Error('Refused'), { body: { message: code } });
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Enroll RFID Card' }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enroll' }));
  expect(state.toastError).toHaveBeenCalledTimes(1);
  const [{ title: shownTitle, description }] = state.toastError.mock.calls[0];
  expect(shownTitle).toBe(title);
  expect(description).not.toContain(code);
});

it('reports a failed reset through the same translated reasons', async () => {
  state.resetFails = Object.assign(new Error('Refused'), { body: { message: 'READER_BUSY' } });
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  await userEvent.click(within(await openRowMenu('AA-BB')).getByRole('menuitem', { name: 'Delete' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Select Attractap' }), { target: { value: '4' } });
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(state.toastError).toHaveBeenCalledWith(expect.objectContaining({ title: 'Attractap busy' }));
});

it('marks a UID-only card with a warning chip, and says so when the setting is off', () => {
  state.allowUidOnlyCards = true;
  const view = render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  const row = () => screen.getByText('EE-FF').closest('tr') as HTMLElement;
  expect(within(row()).getByText('UID only')).toBeInTheDocument();
  expect(within(screen.getByText('AA-BB').closest('tr') as HTMLElement).queryByText(/UID only/)).toBeNull();
  view.unmount();

  state.allowUidOnlyCards = false;
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  expect(within(row()).getByText('UID only, disabled')).toBeInTheDocument();
});

it('does not claim "disabled" before the setting is known', () => {
  state.settingsLoaded = false;
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  expect(screen.getByText('UID only')).toBeInTheDocument();
});

it('deletes a UID-only card after a confirmation, without choosing a reader', async () => {
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  await userEvent.click(within(await openRowMenu('EE-FF')).getByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(state.deleteUidOnly).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(state.deleteUidOnly).toHaveBeenCalledWith({ path: { id: 9 } });
  expect(state.reset).not.toHaveBeenCalled();
  await waitFor(() => expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['cards'] }));
});

it('shows the translated API error when a card cannot be deleted without a reader', async () => {
  state.deleteUidOnlyFails = { message: 'Bad Request', body: { message: 'CARD_NOT_UID_ONLY' } };
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  await userEvent.click(within(await openRowMenu('EE-FF')).getByRole('menuitem', { name: 'Delete' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(state.toastError).toHaveBeenCalledWith({
    title: 'Secure card',
    description: 'Only UID-only cards are deleted without an Attractap. Reset this card through an Attractap.',
  });
});

const licenseError = () =>
  Object.assign(new Error('Forbidden'), {
    status: 403,
    body: { code: LicenseRefusalCode.ModuleMissing, modules: ['attractap'] },
  });

it.each([
  { page: 'all cards', userId: undefined },
  { page: 'one user', userId: 23 },
])('shows the license toast besides the error in the table, again for each refused poll ($page)', ({ userId }) => {
  state.cardsError = licenseError();
  const page = () => (
    <MemoryRouter>
      <RfidCardList userId={userId} />
    </MemoryRouter>
  );
  const view = render(page());
  state.cardsError = licenseError();
  view.rerender(page());
  expect(state.licenseToast).toHaveBeenCalledTimes(2);
  expect(state.licenseToast).toHaveBeenLastCalledWith(
    expect.objectContaining({ code: LicenseRefusalCode.ModuleMissing, modules: ['attractap'] }),
  );
  expect(screen.getByText('Could not load RFID cards')).toBeTruthy();
  expect(state.toastError).not.toHaveBeenCalled();
});

it.each([
  { kind: 'network error', error: new Error('Network down') },
  { kind: '403 without a license code', error: Object.assign(new Error('Forbidden'), { status: 403, body: {} }) },
])('shows other load failures in the table instead of a toast or an empty list ($kind)', ({ error }) => {
  state.cardsError = error;
  const page = () => (
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>
  );
  const view = render(page());
  expect(screen.getByText('Could not load RFID cards')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetchCards).toHaveBeenCalledOnce();
  // The next poll: TanStack Query is back to loading without an error.
  state.cardsLoading = true;
  view.rerender(page());
  expect(screen.getByText('Could not load RFID cards')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' })).toHaveAttribute('data-pending', 'true');
  expect(state.toastError).not.toHaveBeenCalled();
  expect(state.licenseToast).not.toHaveBeenCalled();
});

it('keeps the cards after a failed refresh and warns that the list may be out of date', () => {
  state.cardsError = new Error('Network down');
  state.cardsLoaded = true;
  render(
    <MemoryRouter>
      <RfidCardList />
    </MemoryRouter>,
  );
  expect(screen.getByText('AA-BB')).toBeTruthy();
  expect(screen.getByRole('alert')).toHaveTextContent('The RFID cards could not be reloaded.');
  expect(screen.queryByText('Could not load RFID cards')).toBeNull();
});
