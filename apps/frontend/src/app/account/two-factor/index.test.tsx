import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TwoFactorCard } from './index';
import { IssuedRecoveryCodesHost } from './IssuedRecoveryCodesHost';
import { useIssuedRecoveryCodesStore } from './useIssuedRecoveryCodesStore';
const state = vi.hoisted(() => ({
  status: { enabled: false, required: true } as Record<string, unknown>,
  regenerate: vi.fn(),
  regenerateOptions: {} as { onSuccess: (result: { recoveryCodes: string[] }) => void },
  reload: vi.fn(),
  loading: false,
  start: vi.fn(),
  verify: vi.fn(),
  disable: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key }) }))()),
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ showToast: state.toast }) }));
vi.mock('../../../utils/reloadPage', () => ({ reloadPage: state.reload }));
vi.mock('react-qrcode-logo', () => ({ QRCode: ({ value }: { value: string }) => <output>{value}</output> }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetTwoFactorStatusKey: 'GetTwoFactorStatus',
  useGetIdentityCheckOptionsKey: 'GetIdentityCheckOptions',
  useGetTwoFactorStatus: () => ({
    data: state.status,
    isLoading: state.loading,
    refetch: state.refetch,
  }),
  useSetupTwoFactor: () => ({ mutateAsync: state.start }),
  useVerifyTwoFactor: () => ({ mutateAsync: state.verify }),
  useDisableTwoFactor: () => ({ mutateAsync: state.disable }),
  useRegenerateTwoFactorRecoveryCodes: (_key: unknown, options: typeof state.regenerateOptions) => {
    state.regenerateOptions = options;
    return { mutate: state.regenerate, isPending: false };
  },
}));
let queryClient: QueryClient;

/** The card inside the two-factor gate, which unmounts it when the user is signed out; the host sits at the app root. */
function App({ signedIn = true }: { signedIn?: boolean }) {
  return (
    <QueryClientProvider client={queryClient}>
      {signedIn && <TwoFactorCard />}
      <IssuedRecoveryCodesHost />
    </QueryClientProvider>
  );
}

const renderCard = () =>
  render(<TwoFactorCard />, {
    wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
  });
const identityCheckRefreshed = () =>
  expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['GetIdentityCheckOptions'] });

async function verifySetup() {
  fireEvent.click(screen.getByRole('button', { name: /setup\.(recoveryS|s)tartButton/ }));
  await screen.findByDisplayValue('TESTSECRET');
  fireEvent.change(screen.getByLabelText('setup.codeLabel'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: /setup\.(recoveryV|v)erifyButton/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  queryClient = new QueryClient();
  vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
  useIssuedRecoveryCodesStore.setState({ issued: null, signInAgain: false });
  state.status = { enabled: false, required: true };
  state.loading = false;
  state.start.mockResolvedValue({ secret: 'TESTSECRET', otpauthUrl: 'otpauth://totp/Test' });
  state.verify.mockResolvedValue(undefined);
  state.disable.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('shows policy requirements and completes verified enrollment', async () => {
  renderCard();
  expect(screen.getByText('policy.requiredWarning')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'setup.startButton' }));
  expect(await screen.findByDisplayValue('TESTSECRET')).toHaveAttribute('readonly');
  expect(screen.getByRole('button', { name: 'setup.verifyButton' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('setup.codeLabel'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'setup.verifyButton' }));
  await waitFor(() => expect(state.verify).toHaveBeenCalledWith({ body: { code: '123456' } }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'success.enabled', type: 'success' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  identityCheckRefreshed();
  expect(screen.queryByDisplayValue('TESTSECRET')).toBeNull();
});
it('keeps enrollment details after verification failure and allows regeneration', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  state.verify.mockRejectedValueOnce(new Error('invalid code'));
  renderCard();
  fireEvent.click(screen.getByRole('button', { name: 'setup.startButton' }));
  await screen.findByDisplayValue('TESTSECRET');
  fireEvent.change(screen.getByLabelText('setup.codeLabel'), { target: { value: '111111' } });
  fireEvent.click(screen.getByRole('button', { name: 'setup.verifyButton' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'errors.verifyFailed', type: 'error' }));
  expect(state.refetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'setup.regenerateButton' }));
  await waitFor(() => expect(state.start).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole('button', { name: 'setup.verifyButton' })).toBeDisabled());
});
it('reports setup failure without exposing an incomplete setup', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  state.start.mockRejectedValueOnce(new Error('network'));
  renderCard();
  fireEvent.click(screen.getByRole('button', { name: 'setup.startButton' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'errors.setupFailed', type: 'error' }));
  expect(screen.queryByLabelText('setup.codeLabel')).toBeNull();
});
it('requires a code to disable, preserves it on failure and clears it after success', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  state.status.enabled = true;
  state.disable.mockRejectedValueOnce(new Error('invalid code'));
  renderCard();
  expect(screen.queryByText('policy.requiredWarning')).toBeNull();
  expect(screen.getByRole('button', { name: 'disable.button' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('disable.codeLabel'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'disable.button' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'errors.disableFailed', type: 'error' }));
  expect(screen.getByLabelText('disable.codeLabel')).toHaveValue('123456');
  fireEvent.click(screen.getByRole('button', { name: 'disable.button' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'success.disabled', type: 'success' }));
  expect(state.disable).toHaveBeenLastCalledWith({ body: { code: '123456' } });
  expect(screen.getByLabelText('disable.codeLabel')).toHaveValue('');
  identityCheckRefreshed();
});
it('does not show enrollment actions before status has loaded', () => {
  state.loading = true;
  renderCard();
  expect(screen.queryByRole('button')).toBeNull();
});
it('shows the recovery codes after enabling, and refreshes the status only once they are confirmed', async () => {
  state.verify.mockResolvedValueOnce({ recoveryCodes: ['ABCDE-FGHJK'], recoveryCompleted: false });
  render(<App />);
  await verifySetup();

  expect(await screen.findByText('ABCDE-FGHJK')).toBeTruthy();
  expect(state.toast).toHaveBeenCalledWith({ title: 'success.enabled', type: 'success' });
  expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'codesDialog.confirm' }));
  fireEvent.click(screen.getByRole('button', { name: 'codesDialog.done' }));
  await waitFor(() => expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['GetTwoFactorStatus'] }));
  identityCheckRefreshed();
  await waitFor(() => expect(screen.queryByText('ABCDE-FGHJK')).toBeNull());
  expect(state.reload).not.toHaveBeenCalled();
});
it('words the setup as replacing the authenticator app in a recovery session', async () => {
  state.status = { enabled: true, required: false, recoveryRequired: true, recoveryCodesRemaining: 0 };
  state.verify.mockResolvedValueOnce({ recoveryCodes: ['ABCDE-FGHJK'], recoveryCompleted: true });
  render(<App />);
  expect(screen.getByText('status.recovery')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'disable.button' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'setup.startButton' })).toBeNull();
  await verifySetup();
  expect(screen.queryByRole('button', { name: 'setup.verifyButton' })).toBeNull();
  await waitFor(() =>
    expect(state.toast).toHaveBeenCalledWith({ title: 'success.recoveryCompleted', type: 'success' }),
  );
});
it('keeps the codes of a completed recovery when the app signs out, then sends the user to sign in', async () => {
  state.status = { enabled: true, required: false, recoveryRequired: true, recoveryCodesRemaining: 0 };
  state.verify.mockResolvedValueOnce({ recoveryCodes: ['ABCDE-FGHJK'], recoveryCompleted: true });
  const view = render(<App />);
  await verifySetup();
  expect(await screen.findByText('ABCDE-FGHJK')).toBeTruthy();

  // The completed recovery ended this session: a refetch gets a 401 and the gate unmounts the card.
  view.rerender(<App signedIn={false} />);
  expect(screen.queryByText('status.recovery')).toBeNull();
  expect(screen.getByText('ABCDE-FGHJK')).toBeTruthy();

  fireEvent.click(screen.getByRole('checkbox', { name: 'codesDialog.confirm' }));
  fireEvent.click(screen.getByRole('button', { name: 'codesDialog.done' }));
  expect(await screen.findByText('recovery.completeMessage')).toBeTruthy();
  expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'recovery.completeButton' }));
  expect(state.reload).toHaveBeenCalledOnce();
});
it('shows how many recovery codes are left and warns when none are', () => {
  state.status = { enabled: true, required: false, recoveryRequired: false, recoveryCodesRemaining: 4 };
  const view = renderCard();
  expect(screen.getByText('codes.remaining')).toBeTruthy();
  expect(screen.queryByText('codes.noneHint')).toBeNull();
  view.unmount();

  state.status = { enabled: true, required: false, recoveryRequired: false, recoveryCodesRemaining: 0 };
  renderCard();
  expect(screen.getByText('codes.remainingNone')).toBeTruthy();
  expect(screen.getByText('codes.noneHint')).toBeTruthy();
});
it('generates new recovery codes with a current authenticator code and shows them in the dialog', async () => {
  state.status = { enabled: true, required: false, recoveryRequired: false, recoveryCodesRemaining: 2 };
  renderCard();
  const generate = screen.getByRole('button', { name: 'codes.generateButton' });
  expect(generate).toBeDisabled();
  fireEvent.change(screen.getByLabelText('codes.codeLabel'), { target: { value: '654321' } });
  fireEvent.click(generate);
  expect(state.regenerate).toHaveBeenCalledWith({ body: { code: '654321' } });

  act(() => state.regenerateOptions.onSuccess({ recoveryCodes: ['MNPQR-STUVW'] }));
  expect(await screen.findByText('MNPQR-STUVW')).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'codesDialog.confirm' }));
  fireEvent.click(screen.getByRole('button', { name: 'codesDialog.done' }));
  await waitFor(() => expect(state.refetch).toHaveBeenCalledOnce());
  expect(screen.queryByText('MNPQR-STUVW')).toBeNull();
});
