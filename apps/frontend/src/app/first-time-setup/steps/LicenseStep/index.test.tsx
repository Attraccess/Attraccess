import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LicenseStep } from './index';

const state = vi.hoisted(() => ({
  save: vi.fn(),
  isPending: false,
  status: undefined as undefined | { licenseServerEnabled: boolean | null; telemetryEnabled: boolean | null },
  invalidate: vi.fn(),
  toast: { success: vi.fn(), apiError: vi.fn() },
}));
vi.mock('@attraccess/react-query-client', () => ({
  useApplyFirstTimeSetupSettings: (
    _client: unknown,
    options: { onSuccess: (data: unknown, request: unknown) => void; onError: (error: Error) => void },
  ) => ({
    isPending: state.isPending,
    mutate: (request: unknown) => {
      const error = state.save(request);
      if (error) options.onError(error);
      else options.onSuccess({}, request);
    },
  }),
  useGetFirstTimeSetupStatus: () => ({ data: state.status }),
  UseGetFirstTimeSetupStatusKeyFn: () => ['status'],
  UseGetSystemSettingsKeyFn: () => ['settings'],
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => state.toast }));

const show = (onSuccess?: () => void) => render(<LicenseStep onSuccess={onSuccess} />, { wrapper: MemoryRouter });
const licenseServer = () => screen.getByRole('switch', { name: 'Connect to the license server' });
const telemetry = () => screen.getByRole('switch', { name: 'Send telemetry' });
const typeKey = () => userEvent.type(screen.getByLabelText(/License Key/), ' key-1 ');
const skip = () => userEvent.click(screen.getByRole('button', { name: 'Continue without a license key' }));

describe('LicenseStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.isPending = false;
    state.status = undefined;
    state.save.mockReturnValue(undefined);
  });

  it('has both choices on and sends them with the license key', async () => {
    const onSuccess = vi.fn();
    show(onSuccess);
    expect(licenseServer()).toBeChecked();
    expect(telemetry()).toBeChecked();
    expect(screen.getByText(/daily report of counts/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save license' })).toBeDisabled();

    await typeKey();
    await userEvent.click(screen.getByRole('button', { name: 'Save license' }));
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      body: { app: { licenseKey: 'key-1' }, server: { licenseServerEnabled: true, telemetryEnabled: true } },
    });
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(state.toast.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'License saved' }));
  });

  it('keeps a stored opt-out after the page was reloaded', async () => {
    state.status = { licenseServerEnabled: true, telemetryEnabled: false };
    show();
    expect(licenseServer()).toBeChecked();
    expect(telemetry()).not.toBeChecked();
    await skip();
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      body: { server: { licenseServerEnabled: true, telemetryEnabled: false } },
    });
  });

  it('sends both choices when continuing without a license key', async () => {
    const onSuccess = vi.fn();
    show(onSuccess);
    await skip();
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      body: { server: { licenseServerEnabled: true, telemetryEnabled: true } },
    });
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(state.toast.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Choices saved' }));
  });

  it('sends the telemetry opt-out', async () => {
    show();
    await userEvent.click(telemetry());
    await skip();
    expect(state.save).toHaveBeenCalledWith({
      body: { server: { licenseServerEnabled: true, telemetryEnabled: false } },
    });
  });

  it('sends telemetry as off together with the license server', async () => {
    show();
    await userEvent.click(licenseServer());
    expect(telemetry()).toBeDisabled();
    expect(telemetry()).not.toBeChecked();
    await typeKey();
    await userEvent.click(screen.getByRole('button', { name: 'Save license' }));
    expect(state.save).toHaveBeenCalledWith({
      body: { app: { licenseKey: 'key-1' }, server: { licenseServerEnabled: false, telemetryEnabled: false } },
    });
  });

  it('stays on the step and shows the error when saving fails', async () => {
    const error = new Error('refused');
    state.save.mockReturnValue(error);
    const onSuccess = vi.fn();
    show(onSuccess);
    await skip();
    expect(state.toast.apiError).toHaveBeenCalledWith(expect.objectContaining({ error }));
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('locks the choices and the skip button while saving', () => {
    state.isPending = true;
    show();
    for (const control of [
      licenseServer(),
      telemetry(),
      screen.getByRole('button', { name: 'Continue without a license key' }),
    ]) {
      expect(control).toBeDisabled();
    }
  });
});
