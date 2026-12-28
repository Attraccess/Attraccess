import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GeneralSection } from './index';

const state = vi.hoisted(() => ({
  server: {} as Record<string, unknown>,
  isSaving: false,
  loadFailed: false,
  save: vi.fn(),
  onSuccess: undefined as undefined | ((data: unknown) => void),
  invalidate: vi.fn(),
  setQueryData: vi.fn(),
  toast: { success: vi.fn(), apiError: vi.fn() },
}));
vi.mock('@attraccess/react-query-client', () => ({
  ResourceActivityVisibility: { ALL: 'all', INTRODUCED: 'introduced' },
  ResourceListVisibility: { AUTHENTICATED: 'authenticated', PERMITTED_ONLY: 'permitted-only' },
  useGetSystemSettings: () => ({
    data: state.loadFailed
      ? undefined
      : { app: { url: 'https://example.org', publicInternetUrl: null, defaultLanguage: 'en' }, server: state.server },
    isLoading: false,
  }),
  useUpdateSystemSettings: (_client: unknown, options: { onSuccess: (data: unknown) => void }) => {
    state.onSuccess = options.onSuccess;
    return { mutateAsync: state.save, isPending: state.isSaving };
  },
  useGetResourceVisibilitySettings: () => ({ data: { activityVisibility: 'all', listVisibility: 'authenticated' } }),
  useUpdateResourceVisibilitySettings: () => ({ mutateAsync: vi.fn(), isPending: false }),
  UseGetSystemSettingsKeyFn: () => ['settings'],
  UseGetSystemLanguageKeyFn: () => ['language'],
  UseListLicenseKeysKeyFn: () => ['license-keys'],
  UseGetLicenseInformationKeyFn: () => ['license-information'],
  UseGetResourceVisibilitySettingsKeyFn: () => ['visibility'],
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, setQueryData: state.setQueryData }),
}));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => state.toast }));
vi.mock('./LicenseKeys', () => ({ LicenseKeys: () => null }));
vi.mock('./LicenseServer', () => ({ LicenseServer: () => null }));

const MB = 1024 * 1024;
const frontendUrl = () => screen.getByLabelText('Separate frontend address');
const uploadSize = () => screen.getByRole('textbox', { name: 'Maximum upload size (MB)' });
const cacheDays = () => screen.getByRole('textbox', { name: 'Image cache (days)' });
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));
const retype = async (field: HTMLElement, text: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, text);
  await userEvent.tab();
};

describe('GeneralSection: server settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.isSaving = false;
    state.loadFailed = false;
    state.save.mockImplementation(async (request) => state.onSuccess?.({ saved: request.body }));
    state.server = {
      frontendUrl: 'https://old.example.org',
      trustedOrigins: [],
      trustProxy: '',
      sessionCookieMaxAgeMs: 604_800_000,
      maxFileSizeBytes: 10 * MB,
      imageCacheMaxAgeDays: 7,
      mcpOauthClients: '',
      hideBilling: false,
    };
  });

  it('shows the saved values and sends only the changed ones, sizes in bytes', async () => {
    render(<GeneralSection />);
    expect(uploadSize()).toHaveValue('10');
    expect(cacheDays()).toHaveValue('7');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    await retype(uploadSize(), '25');
    await retype(cacheDays(), '0');
    await save();
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      body: { server: { maxFileSizeBytes: 25 * MB, imageCacheMaxAgeDays: 0 } },
    });
    expect(state.toast.success).toHaveBeenCalled();
    expect(state.setQueryData).toHaveBeenCalledWith(['settings'], expect.anything());
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('hides billing with a switch', async () => {
    render(<GeneralSection />);
    await userEvent.click(screen.getByRole('switch', { name: 'Hide payments and billing' }));
    await save();
    expect(state.save).toHaveBeenCalledExactlyOnceWith({ body: { server: { hideBilling: true } } });
  });

  it('clears the frontend address with null and refuses one without a scheme', async () => {
    render(<GeneralSection />);
    await retype(frontendUrl(), 'app.example.org');
    await save();
    expect(state.save).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a full URL, including http:// or https://.')).toBeInTheDocument();

    await userEvent.clear(frontendUrl());
    await save();
    expect(state.save).toHaveBeenCalledWith({ body: { server: { frontendUrl: null } } });
  });

  it('refuses an empty upload size and says which sizes are allowed', async () => {
    render(<GeneralSection />);
    await userEvent.clear(uploadSize());
    await userEvent.tab();
    await save();
    expect(state.save).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a size from 0.001 to 100 MB.')).toBeInTheDocument();
  });

  it('does not count leaving a rounded upload size as an edit', async () => {
    state.server.maxFileSizeBytes = 5_000_000;
    render(<GeneralSection />);
    expect(uploadSize()).toHaveValue('4.768');
    await userEvent.click(uploadSize());
    await userEvent.tab();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('keeps the edit and shows the error of the server when the save fails', async () => {
    const error = new Error('refused');
    state.save.mockRejectedValue(error);
    render(<GeneralSection />);
    await retype(cacheDays(), '30');
    await save();
    expect(state.toast.apiError).toHaveBeenCalledWith(expect.objectContaining({ error }));
    expect(cacheDays()).toHaveValue('30');

    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(cacheDays()).toHaveValue('7');
  });

  it('locks the fields while saving', () => {
    state.isSaving = true;
    render(<GeneralSection />);
    for (const field of [frontendUrl(), uploadSize(), cacheDays()]) {
      expect(field).toBeDisabled();
    }
  });

  it('saves another change while a value from an earlier version is outside the limits', async () => {
    state.server.maxFileSizeBytes = 200 * MB;
    render(<GeneralSection />);
    await retype(cacheDays(), '30');
    await save();
    expect(state.save).toHaveBeenCalledWith({ body: { server: { imageCacheMaxAgeDays: 30 } } });
  });

  it('shows a stored value above the limit as it is and saves the limit instead', async () => {
    state.server.maxFileSizeBytes = 200 * MB;
    render(<GeneralSection />);
    expect(uploadSize()).toHaveValue('200');
    await retype(uploadSize(), '100');
    await save();
    expect(state.save).toHaveBeenCalledWith({ body: { server: { maxFileSizeBytes: 100 * MB } } });
  });

  it('says so instead of showing empty fields when the settings cannot be loaded', () => {
    state.loadFailed = true;
    render(<GeneralSection />);
    expect(screen.getByText('The settings could not be loaded. Reload the page to try again.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
