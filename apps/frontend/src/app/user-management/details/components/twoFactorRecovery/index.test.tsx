import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TwoFactorRecoverySection } from './index';
import apiEn from '../../../../../global-translations/api-errors.en.json';
import apiDe from '../../../../../global-translations/api-errors.de.json';
import en from './en.json';

const state = vi.hoisted(() => ({
  permissions: ['users.two-factor.reset'] as string[],
  me: 1,
  overview: undefined as Record<string, unknown> | undefined,
  options: { eligible: false, readers: [] } as { eligible: boolean; readers: { id: number; name: string }[] },
  check: undefined as Record<string, unknown> | undefined,
  recover: vi.fn(),
  recoverOptions: {} as { onSuccess: (result: unknown) => void; onError: (error: unknown) => void },
  approve: vi.fn(),
  reject: vi.fn(),
  issue: vi.fn(),
  issueOptions: {} as { onSuccess: (result: unknown) => void },
  start: vi.fn(),
  startOptions: {} as { onSuccess: (check: unknown) => void },
  cancel: vi.fn(),
  recoverError: null as unknown,
  attractap: 'licensed',
  listReaders: vi.fn(),
  toast: vi.fn(),
  apiError: vi.fn(),
  success: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useGetUserTwoFactorRecovery: () => ({ data: state.overview }),
  useListTwoFactorIdentityCheckReaders: (_params: unknown, _key: unknown, options: { enabled?: boolean }) => {
    state.listReaders(options);
    return { data: options.enabled ? state.options : undefined };
  },
  useGetTwoFactorIdentityCheck: () => ({ data: state.check }),
  useStartTwoFactorIdentityCheck: (_key: unknown, options: typeof state.startOptions) => {
    state.startOptions = options;
    return { mutate: state.start, isPending: false };
  },
  useCancelTwoFactorIdentityCheck: () => ({ mutate: state.cancel }),
  useRecoverUserTwoFactor: (_key: unknown, options: typeof state.recoverOptions) => {
    state.recoverOptions = options;
    return { mutate: state.recover, isPending: false, error: state.recoverError };
  },
  useApproveUserTwoFactorRecovery: () => ({ mutateAsync: state.approve, isPending: false }),
  useRejectUserTwoFactorRecovery: () => ({ mutateAsync: state.reject, isPending: false }),
  useIssueApprovedUserTwoFactorRecovery: (_key: unknown, options: typeof state.issueOptions) => {
    state.issueOptions = options;
    return { mutateAsync: state.issue, isPending: false };
  },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>();
  const lookup = (tree: unknown, key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown> | undefined)?.[part], tree);
  return {
    ...actual,
    useTranslations: (locales: { en: Record<string, unknown> }) => ({
      t: (key: string, vars?: Record<string, unknown>) => {
        const value = lookup(locales.en, key);
        if (typeof value !== 'string') return key;
        return Object.entries(vars ?? {}).reduce((text, [name, v]) => text.replaceAll(`{{${name}}}`, String(v)), value);
      },
      tExists: (key: string) => lookup(locales.en, key) !== undefined,
    }),
    useDateTimeFormatter: () => (date: string | Date | null) => (date ? `@${String(date)}` : '-'),
  };
});
vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: state.attractap, refusal: null }),
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: state.me }, hasPermission: (key: string) => state.permissions.includes(key) }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ showToast: state.toast, apiError: state.apiError, success: state.success }),
}));

/** The English text of a translation key. */
const L = (key: string) =>
  key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown>)[part], en) as string;

const REQUEST = {
  id: 5,
  userId: 7,
  requesterId: 2,
  requesterName: 'Grace',
  method: 'in_person',
  reason: 'Lost the phone',
  status: 'pending',
  expiresAt: '2026-12-12T10:00:00Z',
  approvalExpiresAt: null,
};
const OVERVIEW = {
  totpEnabled: true,
  recoveryCodesRemaining: 3,
  ssoUser: false,
  privileged: false,
  recoveryPending: false,
  activeCode: null,
  pendingRequest: null,
  blockedUntil: null,
  inPersonOnlyUntil: null,
  eligibleApproverCount: 2,
  canDecide: false,
  canIssueApproved: false,
};

function show() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TwoFactorRecoverySection userId={7} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, {
    permissions: ['users.two-factor.reset'],
    me: 1,
    overview: { ...OVERVIEW },
    options: { eligible: false, readers: [] },
    check: undefined,
    recoverError: null,
    attractap: 'licensed',
  });
  state.approve.mockResolvedValue(undefined);
  state.reject.mockResolvedValue(undefined);
  state.issue.mockResolvedValue(undefined);
});
afterEach(cleanup);

it('is hidden without users.two-factor.reset', () => {
  state.permissions = ['users.read'];
  expect(show().container).toBeEmptyDOMElement();
});

it('shows the two-factor status of the user', () => {
  state.overview = { ...OVERVIEW, activeCode: { issuedAt: '2026-12-11T10:00:00Z', expiresAt: '2026-12-11T10:30:00Z' } };
  show();
  expect(screen.getByText(L('status.totpEnabled'))).toBeTruthy();
  expect(document.querySelector('[data-cy="user-details-two-factor-codes-left"]')?.textContent).toBe('3');
  expect(screen.getByText('Valid until @2026-12-11T10:30:00Z')).toBeTruthy();
});

it('explains why a single sign-on user, or your own account, cannot be recovered', () => {
  state.overview = { ...OVERVIEW, ssoUser: true };
  const sso = show();
  expect(screen.getByText(en.notes.sso)).toBeTruthy();
  expect(screen.queryByRole('button', { name: L('actions.recover') })).toBeNull();
  sso.unmount();

  state.overview = { ...OVERVIEW };
  state.me = 7;
  show();
  expect(screen.getByText(en.notes.self)).toBeTruthy();
  expect(screen.queryByRole('button', { name: L('actions.recover') })).toBeNull();
});

async function openModal() {
  await userEvent.click(screen.getByRole('button', { name: L('actions.recover') }));
  return screen.findByText(en.modal.warning);
}

it('warns about verifying the identity, and issues a code in person with a reason of at least 10 characters', async () => {
  show();
  await openModal();
  const submit = screen.getByRole('button', { name: L('modal.submitIssue') });
  expect(submit).toBeDisabled();
  // Card tap stays visible but disabled, and says why (this user has no card with encryption).
  expect(screen.getByRole('radio', { name: en.modal.method.card_tap.label })).toBeDisabled();
  expect(screen.getByText(en.modal.method.card_tap.noAesCard)).toBeTruthy();
  expect(screen.getByRole('radio', { name: en.modal.method.in_person.label })).toBeChecked();

  await userEvent.type(screen.getByRole('textbox', { name: L('modal.reasonLabel') }), 'too short');
  expect(submit).toBeDisabled();
  await userEvent.type(screen.getByRole('textbox', { name: L('modal.reasonLabel') }), ' enough');
  await userEvent.click(submit);
  expect(state.recover).toHaveBeenCalledWith({
    path: { userId: 7 },
    body: { method: 'in_person', reason: 'too short enough' },
  });
});

it.each(['missing', 'loading'])('offers no card tap and asks for no readers while Attractap is %s', async (status) => {
  state.attractap = status;
  state.options = { eligible: true, readers: [{ id: 3, name: 'Front desk' }] };
  show();
  await userEvent.click(screen.getByRole('button', { name: L('actions.recover') }));

  expect(await screen.findByText(en.modal.warningWithoutReaders)).toBeTruthy();
  expect(screen.getByRole('radio', { name: en.modal.method.in_person.label })).toBeChecked();
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(state.listReaders).not.toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
});

it('shows the code once, with its expiry, after a recovery and hides it again on close', async () => {
  show();
  await openModal();
  await act(async () =>
    state.recoverOptions.onSuccess({ outcome: 'issued', code: 'ABCDE-FGHJK', expiresAt: '2026-12-11T10:30:00Z' }),
  );
  expect(await screen.findByText('ABCDE-FGHJK')).toBeTruthy();
  expect(screen.getByText(en.reveal.text)).toBeTruthy();
  expect(screen.getByText(/Valid until @2026-12-11T10:30:00Z/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: L('reveal.done') }));
  expect(screen.queryByText('ABCDE-FGHJK')).toBeNull();
  // The code is not kept: opening the modal again starts from scratch.
  await openModal();
  expect(screen.queryByText('ABCDE-FGHJK')).toBeNull();
});

it('tells that a second administrator must approve a privileged user, and shows the request instead of a code', async () => {
  state.overview = { ...OVERVIEW, privileged: true };
  show();
  await openModal();
  expect(screen.getByText(en.modal.privileged)).toBeTruthy();
  expect(screen.getByRole('button', { name: L('modal.submitRequest') })).toBeTruthy();
  await act(async () => state.recoverOptions.onSuccess({ outcome: 'approval_required', request: REQUEST }));
  expect(state.success).toHaveBeenCalledWith({ title: L('modal.requested') });
  expect(screen.queryByText(en.modal.warning)).toBeNull();
});

it('blocks a privileged recovery when no other administrator can approve', async () => {
  state.overview = { ...OVERVIEW, privileged: true, eligibleApproverCount: 0 };
  show();
  await openModal();
  expect(screen.getByText(en.modal.noApprover)).toBeTruthy();
  await userEvent.type(screen.getByRole('textbox', { name: L('modal.reasonLabel') }), 'a long enough reason');
  expect(screen.getByRole('button', { name: L('modal.submitRequest') })).toBeDisabled();
});

it('offers the card tap only when the user has a suitable card, and needs the passed check id', async () => {
  state.options = { eligible: true, readers: [{ id: 3, name: 'Workshop door' }] };
  show();
  await openModal();
  await userEvent.click(screen.getByRole('radio', { name: en.modal.method.card_tap.label }));
  await userEvent.type(screen.getByRole('textbox', { name: L('modal.reasonLabel') }), 'a long enough reason');
  expect(screen.getByRole('button', { name: L('modal.submitIssue') })).toBeDisabled();

  await userEvent.click(screen.getByRole('button', { name: L('modal.card.start') }));
  expect(state.start).toHaveBeenCalledWith({ path: { userId: 7 }, body: { readerId: 3 } });
  state.check = { id: 'check-1', readerId: 3, state: 'armed', armedUntil: new Date(Date.now() + 60_000).toISOString() };
  await act(async () => state.startOptions.onSuccess({ id: 'check-1' }));
  expect(await screen.findByText(/Waiting for the card/)).toBeTruthy();
  expect(screen.getByRole('button', { name: L('modal.submitIssue') })).toBeDisabled();

  state.check = { ...state.check, state: 'passed', passedAt: new Date().toISOString() };
  await act(async () => state.startOptions.onSuccess({ id: 'check-1' }));
  const submit = await screen.findByRole('button', { name: L('modal.submitIssue') });
  await waitFor(() => expect(submit).toBeEnabled());
  await userEvent.click(submit);
  expect(state.recover).toHaveBeenCalledWith({
    path: { userId: 7 },
    body: { method: 'card_tap', reason: 'a long enough reason', identityCheckId: 'check-1' },
  });
});

it('shows a translated refusal inside the dialog, with the date of a pause after a password reset', async () => {
  state.recoverError = {
    status: 409,
    body: { message: 'TwoFactorRecoveryAfterPasswordReset', blockedUntil: '2026-12-18T00:00:00Z' },
  };
  show();
  await openModal();
  const alert = document.querySelector('[data-cy="two-factor-recovery-error"]') as HTMLElement;
  expect(within(alert).getByText(apiEn.TwoFactorRecoveryAfterPasswordReset.title)).toBeTruthy();
  expect(alert.textContent).toContain(apiEn.TwoFactorRecoveryAfterPasswordReset.description);
  expect(alert.textContent).toContain('Paused until @2026-12-18T00:00:00Z');
});

it.each([
  [{ status: 429, body: { message: 'TooManyAuthAttempts', retryAfterSeconds: 90 } }, 'Please wait 2 minutes before'],
  [{ status: 400, body: { message: 'Reader is busy' } }, 'Reader is busy'],
])('says why a recovery was refused: %o', async (error, text) => {
  state.recoverError = error;
  show();
  await openModal();
  expect(document.querySelector('[data-cy="two-factor-recovery-error"]')?.textContent).toContain(text);
});

it('lets another administrator approve or reject a pending request with a note', async () => {
  state.overview = { ...OVERVIEW, privileged: true, pendingRequest: REQUEST, canDecide: true };
  show();
  expect(screen.getByText('Requested by Grace (in person)')).toBeTruthy();
  expect(screen.getByText('Reason: Lost the phone')).toBeTruthy();

  await userEvent.click(screen.getByRole('button', { name: L('actions.approve') }));
  const dialog = await screen.findByRole('alertdialog');
  await userEvent.click(within(dialog).getByRole('button', { name: L('actions.approve') }));
  expect(state.approve).not.toHaveBeenCalled();
  expect(within(dialog).getByText(L('request.decision.noteInvalid'))).toBeTruthy();
  await userEvent.type(
    within(dialog).getByRole('textbox', { name: L('request.decision.noteLabel') }),
    'Checked by phone',
  );
  await userEvent.click(within(dialog).getByRole('button', { name: L('actions.approve') }));
  await waitFor(() =>
    expect(state.approve).toHaveBeenCalledWith({
      path: { userId: 7, requestId: 5 },
      body: { note: 'Checked by phone' },
    }),
  );

  await userEvent.click(screen.getByRole('button', { name: L('actions.reject') }));
  const rejectDialog = await screen.findByRole('alertdialog');
  await userEvent.type(within(rejectDialog).getByRole('textbox', { name: L('request.decision.noteLabel') }), 'Not now');
  await userEvent.click(within(rejectDialog).getByRole('button', { name: L('actions.reject') }));
  await waitFor(() =>
    expect(state.reject).toHaveBeenCalledWith({ path: { userId: 7, requestId: 5 }, body: { note: 'Not now' } }),
  );
});

it('shows no approve or reject buttons to someone who cannot decide', () => {
  state.overview = { ...OVERVIEW, privileged: true, pendingRequest: { ...REQUEST, requesterId: 1 }, canDecide: false };
  show();
  expect(screen.queryByRole('button', { name: L('actions.approve') })).toBeNull();
  expect(screen.queryByRole('button', { name: L('actions.reject') })).toBeNull();
  expect(screen.getByText(/You asked for this recovery/)).toBeTruthy();
});

it('lets the requesting administrator issue the code of an approved request after a confirmation', async () => {
  state.overview = {
    ...OVERVIEW,
    privileged: true,
    pendingRequest: { ...REQUEST, requesterId: 1, status: 'approved', approvalExpiresAt: '2026-12-12T10:00:00Z' },
    canIssueApproved: true,
  };
  show();
  await userEvent.click(screen.getByRole('button', { name: L('actions.showCode') }));
  const dialog = await screen.findByRole('alertdialog');
  expect(within(dialog).getByText(L('request.issue.message'))).toBeTruthy();
  expect(state.issue).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: L('actions.showCode') }));
  expect(state.issue).toHaveBeenCalledWith({ path: { userId: 7, requestId: 5 } });
  await act(async () =>
    state.issueOptions.onSuccess({ outcome: 'issued', code: 'MNPQR-STUVW', expiresAt: '2026-12-11T10:30:00Z' }),
  );
  expect(await screen.findByText('MNPQR-STUVW')).toBeTruthy();
});

it.each([
  'TwoFactorRecoverySelfNotAllowed',
  'TwoFactorRecoverySsoUser',
  'TwoFactorNotEnabled',
  'TwoFactorRecoveryUserDisabled',
  'TwoFactorRecoveryAfterPasswordReset',
  'TwoFactorRecoveryInPersonOnly',
  'TwoFactorRecoveryNoApprover',
  'TwoFactorRecoveryIdentityCheckMissing',
  'TwoFactorRecoveryApprovalMissing',
  'TwoFactorRecoveryApproverNotEligible',
  'TwoFactorRecoveryRequestNotFound',
  'TwoFactorRecoveryRequestNotOpen',
  'TwoFactorIdentityCheckNoAesCard',
  'IdentityCheckNotFound',
  'PasswordResetBlockedAfterTwoFactorRecovery',
  'TwoFactorSetupRequired',
  'TwoFactorRecoveryReasonRequired',
  'TwoFactorRecoveryNoteRequired',
])('translates the %s error in en and de', (message) => {
  for (const translations of [apiEn, apiDe] as Record<string, { title?: string; description?: string }>[]) {
    expect(translations[message]?.title).toBeTruthy();
    expect(translations[message]?.description).toBeTruthy();
  }
});

it('starts each decision with an empty note, also after a cancelled dialog', async () => {
  state.overview = { ...OVERVIEW, privileged: true, pendingRequest: REQUEST, canDecide: true };
  show();
  await userEvent.click(screen.getByRole('button', { name: L('actions.approve') }));
  const dialog = await screen.findByRole('alertdialog');
  await userEvent.click(within(dialog).getByRole('button', { name: L('actions.approve') }));
  await userEvent.type(within(dialog).getByRole('textbox', { name: L('request.decision.noteLabel') }), 'ab');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

  await userEvent.click(screen.getByRole('button', { name: L('actions.reject') }));
  const rejectDialog = await screen.findByRole('alertdialog');
  expect(within(rejectDialog).getByRole('textbox', { name: L('request.decision.noteLabel') })).toHaveValue('');
  expect(within(rejectDialog).queryByText(L('request.decision.noteInvalid'))).toBeNull();
});

it('counts the reason like the server: line breaks and repeated spaces are one space', async () => {
  show();
  await openModal();
  const reason = screen.getByRole('textbox', { name: L('modal.reasonLabel') });
  await userEvent.type(reason, 'abc     {Enter}{Enter}  def');
  expect(screen.getByRole('button', { name: L('modal.submitIssue') })).toBeDisabled();
  await userEvent.type(reason, 'ghi');
  await userEvent.click(screen.getByRole('button', { name: L('modal.submitIssue') }));
  expect(state.recover).toHaveBeenCalledWith({
    path: { userId: 7 },
    body: { method: 'in_person', reason: 'abc defghi' },
  });
});

it('warns that a new recovery replaces an open request or an unused code', async () => {
  state.overview = { ...OVERVIEW, activeCode: { issuedAt: '2026-12-11T10:00:00Z', expiresAt: '2026-12-11T10:30:00Z' } };
  const view = show();
  await openModal();
  expect(screen.getByText(/A new recovery replaces it, and the old code stops working/)).toBeTruthy();
  expect(screen.getByText(/@2026-12-11T10:30:00Z\. A new recovery/)).toBeTruthy();
  view.unmount();

  state.overview = { ...OVERVIEW, pendingRequest: { ...REQUEST, requesterId: 1 } };
  show();
  await openModal();
  expect(screen.getByText(/waits for approval until @2026-12-12T10:00:00Z/)).toBeTruthy();
});

it('shows how long a passed card check is valid, and lets the administrator start a new one after a refusal', async () => {
  state.options = { eligible: true, readers: [{ id: 3, name: 'Workshop door' }] };
  show();
  await openModal();
  await userEvent.click(screen.getByRole('radio', { name: en.modal.method.card_tap.label }));
  await userEvent.type(screen.getByRole('textbox', { name: L('modal.reasonLabel') }), 'a long enough reason');
  await userEvent.click(screen.getByRole('button', { name: L('modal.card.start') }));
  const passedAt = new Date();
  state.check = {
    id: 'check-1',
    readerId: 3,
    state: 'passed',
    armedUntil: passedAt.toISOString(),
    passedAt: passedAt.toISOString(),
  };
  await act(async () => state.startOptions.onSuccess({ id: 'check-1' }));
  expect(await screen.findByText(/Card checked\. You can continue until @/)).toBeTruthy();
  const submit = screen.getByRole('button', { name: L('modal.submitIssue') });
  await waitFor(() => expect(submit).toBeEnabled());
  expect(screen.getByRole('button', { name: L('modal.card.start') })).toBeDisabled();

  // The server no longer accepts the check (used, or passed over 10 minutes ago).
  state.check = undefined;
  await act(async () =>
    state.recoverOptions.onError({ status: 400, body: { message: 'TwoFactorRecoveryIdentityCheckMissing' } }),
  );
  await waitFor(() => expect(screen.getByRole('button', { name: L('modal.submitIssue') })).toBeDisabled());
  expect(screen.queryByText(/Card checked/)).toBeNull();
  expect(screen.getByRole('button', { name: L('modal.card.start') })).toBeEnabled();
});

it('words a refusal because two-factor is off for the recovered user, not for the administrator', async () => {
  state.recoverError = { status: 400, body: { message: 'TwoFactorNotEnabled' } };
  show();
  await openModal();
  const alert = document.querySelector('[data-cy="two-factor-recovery-error"]') as HTMLElement;
  expect(alert.textContent).toContain(en.errors.notEnabled.description);
  expect(alert.textContent).not.toContain(apiEn.TwoFactorNotEnabled.description);
});
