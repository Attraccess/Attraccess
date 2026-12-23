import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { SettingsSaveBar } from '../../../components/SettingsSaveBar';
import { useServerAccessDrafts } from '../useServerAccessDrafts';
import { ServerAccessCard } from './ServerAccessCard';

/** The card with its drafts and a save bar, the way the security section wires them. */
function Harness() {
  const drafts = useServerAccessDrafts();
  return (
    <>
      <ServerAccessCard drafts={drafts} />
      <SettingsSaveBar
        isDirty={drafts.isDirty}
        isSaving={drafts.isSaving}
        isSaveDisabled={drafts.isSaveDisabled}
        onSave={() => void drafts.save()}
        onDiscard={drafts.discard}
      />
    </>
  );
}

const state = vi.hoisted(() => ({
  settings: undefined as unknown,
  isLoading: false,
  isSaving: false,
  save: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidate: vi.fn(() => Promise.resolve()),
  setQueryData: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetSystemSettings: () => ({ data: state.settings, isLoading: state.isLoading }),
  useUpdateSystemSettings: () => ({ mutateAsync: state.save, isPending: state.isSaving }),
  UseGetSystemSettingsKeyFn: () => ['settings'],
  UseGetNetworkRestrictionSettingsKeyFn: () => ['network'],
  useGetNetworkRestrictionStatusKey: 'network-status',
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, setQueryData: state.setQueryData }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));

const DAY = 24 * 60 * 60 * 1000;
const origins = () => screen.getByRole('textbox', { name: 'Approved websites' });
const proxies = () => screen.getByRole('textbox', { name: 'Trusted proxies' });
const cookieDays = () => screen.getByRole('textbox', { name: 'Sign-in cookie lifetime (days)' });
const clients = () => screen.getByRole('textbox', { name: 'MCP OAuth clients' });
const saveButton = () => screen.getByRole('button', { name: 'Save' });

describe('ServerAccessCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTranslationState.getState().setLanguage('en');
    Object.assign(state, { isLoading: false, isSaving: false });
    state.save.mockResolvedValue({ server: {} });
    state.settings = {
      server: {
        frontendUrl: null,
        trustedOrigins: ['https://a.example'],
        trustProxy: '',
        sessionCookieMaxAgeMs: 7 * DAY,
        maxFileSizeBytes: 1024,
        imageCacheMaxAgeDays: 7,
        mcpOauthClients: '',
        licenseServerEnabled: true,
        telemetryEnabled: true,
      },
    };
  });

  it('warns about trusting a proxy that is not in front of the server', () => {
    render(<Harness />);
    expect(screen.getByText(/clients can fake their address/)).toBeInTheDocument();
    expect(cookieDays()).toHaveValue('7');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('adds websites as exact origins only and sends only the changed setting', async () => {
    render(<Harness />);
    await userEvent.type(origins(), 'https://*.b.example{Enter}');
    expect(screen.getByText(/"https:\/\/\*\.b\.example" is not a website address/)).toBeInTheDocument();
    await userEvent.clear(origins());
    await userEvent.type(origins(), 'https://A.example/{Enter}');
    expect(screen.getByText('This value is already in the list.')).toBeInTheDocument();
    await userEvent.clear(origins());
    await userEvent.type(origins(), 'https://b.example{Enter}');
    await userEvent.click(saveButton());
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      body: { server: { trustedOrigins: ['https://a.example', 'https://b.example'] } },
    });
  });

  it('blocks Save for a proxy value the server refuses, then saves a valid one and refreshes the own address', async () => {
    render(<Harness />);
    await userEvent.type(proxies(), 'proxy.example');
    expect(screen.getByText(/Enter a number, true, false/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.clear(proxies());
    await userEvent.type(proxies(), '1');
    await userEvent.click(saveButton());
    expect(state.save).toHaveBeenCalledWith({ body: { server: { trustProxy: '1' } } });
    await waitFor(() => expect(state.success).toHaveBeenCalled());
    expect(state.setQueryData).toHaveBeenCalledWith(['settings'], { server: {} });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['network'] });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['network-status'] });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('saves the cookie lifetime in milliseconds and refuses less than five minutes', async () => {
    render(<Harness />);
    await userEvent.clear(cookieDays());
    await userEvent.type(cookieDays(), '0');
    await userEvent.tab();
    expect(screen.getByText(/Enter a time from 5 minutes/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await userEvent.clear(cookieDays());
    await userEvent.type(cookieDays(), '30');
    await userEvent.tab();
    await userEvent.click(saveButton());
    expect(state.save).toHaveBeenCalledWith({ body: { server: { sessionCookieMaxAgeMs: 30 * DAY } } });
  });

  it('saves another change while a lifetime from an earlier version is outside the limits', async () => {
    (state.settings as { server: { sessionCookieMaxAgeMs: number } }).server.sessionCookieMaxAgeMs = 1000;
    render(<Harness />);
    await userEvent.type(proxies(), '1');
    await userEvent.click(saveButton());
    expect(state.save).toHaveBeenCalledWith({ body: { server: { trustProxy: '1' } } });
  });

  it('checks the MCP clients before saving them', async () => {
    render(<Harness />);
    fireEvent.change(clients(), { target: { value: '{' } });
    expect(screen.getByText('This is not valid JSON.')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    const value = '[{"client_id":"app","redirect_uris":["https://app.example/cb"]}]';
    fireEvent.change(clients(), { target: { value } });
    await userEvent.click(saveButton());
    expect(state.save).toHaveBeenCalledWith({ body: { server: { mcpOauthClients: value } } });
  });

  it('keeps the edit and shows the reason when the server refuses it; Discard clears both', async () => {
    state.save.mockRejectedValue(Object.assign(new Error('Bad Request'), { body: { message: ['too many proxies'] } }));
    render(<Harness />);
    await userEvent.type(proxies(), '2');
    await userEvent.click(saveButton());
    expect(await screen.findByText('too many proxies')).toBeInTheDocument();
    expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ description: 'too many proxies' }));
    expect(proxies()).toHaveValue('2');

    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(proxies()).toHaveValue('');
    expect(screen.queryByText('too many proxies')).toBeNull();
  });

  it('locks the fields while saving', () => {
    state.isSaving = true;
    render(<Harness />);
    for (const field of [origins(), proxies(), cookieDays(), clients()]) expect(field).toBeDisabled();
  });

  it('shows loading and a failed load instead of empty fields', () => {
    state.settings = undefined;
    state.isLoading = true;
    const { rerender } = render(<Harness />);
    expect(screen.getByText(/Loading connection settings/)).toBeInTheDocument();
    state.isLoading = false;
    rerender(<Harness />);
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
  });

  it('speaks German', () => {
    useTranslationState.getState().setLanguage('de');
    render(<Harness />);
    expect(screen.getByRole('textbox', { name: 'Vertrauenswürdige Proxys' })).toBeInTheDocument();
    useTranslationState.getState().setLanguage('en');
  });
});
