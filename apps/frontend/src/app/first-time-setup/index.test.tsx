import { useReducer } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FirstTimeSetupPage } from './index';
const state = vi.hoisted(() => ({
  loading: false,
  languageConfigured: false,
  languageLoading: false,
  refresh: () => undefined as void,
  failed: false,
  /** What the API says; the page knows it only after a request. */
  server: undefined as unknown,
  status: undefined as
    | undefined
    | {
        available: boolean;
        url?: string | null;
        stepsCompleted?: {
          app?: boolean;
          smtp?: boolean;
          license?: boolean;
          admin?: boolean;
          adminEmailVerified?: boolean;
        };
      },
  statusOptions: undefined as unknown,
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key }) }))()),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: async () => {
      if (state.server) state.status = state.server as typeof state.status;
      state.refresh();
    },
    getQueryData: () => state.status,
  }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  UseGetFirstTimeSetupStatusKeyFn: () => ['setup-status'],
  UseGetSystemLanguageKeyFn: () => ['system-language'],
  useGetSystemLanguage: () => ({
    data: state.languageLoading ? undefined : { configured: state.languageConfigured },
    isLoading: state.languageLoading,
  }),
  useGetFirstTimeSetupStatus: (_client: unknown, _key: unknown, options: unknown) => {
    state.statusOptions = options;
    const [, refresh] = useReducer((n: number) => n + 1, 0);
    state.refresh = refresh;
    return { data: state.status, isLoading: state.loading, isError: state.failed };
  },
}));
vi.mock('../settings/forms/AppSettingsForm', () => ({
  AppSettingsForm: ({
    onNext,
    onSetupClosed,
    endpoint,
  }: {
    onNext: () => void;
    onSetupClosed: () => void;
    endpoint: string;
  }) => (
    <>
      <button onClick={onNext}>Save URL {endpoint}</button>
      <button onClick={onSetupClosed}>URL refused</button>
    </>
  ),
}));
vi.mock('../settings/forms/SmtpSettingsForm', () => ({
  SmtpSettingsForm: ({ onNext, isStored }: { onNext: () => void; isStored: boolean }) => (
    <button onClick={onNext}>{isStored ? 'Save SMTP again' : 'Save SMTP'}</button>
  ),
}));
vi.mock('./steps/LicenseStep', () => ({
  LicenseStep: ({
    isLicensed,
    isActive,
    url,
    onSuccess,
    onSkip,
  }: {
    isLicensed: boolean;
    isActive: boolean;
    url?: string | null;
    onSuccess: () => void;
    onSkip: () => void;
  }) => (
    <>
      <button
        onClick={() => {
          // Like the real step: a saved license is in the status before the next step opens.
          if (state.status) {
            state.status = { ...state.status, stepsCompleted: { ...state.status.stepsCompleted, license: true } };
          }
          onSuccess();
          state.refresh();
        }}
      >
        {isLicensed ? 'Next' : 'Save license'}
      </button>
      <button onClick={onSkip}>Skip license</button>
      <output data-testid="license-props">{`${isActive ? 'open' : 'closed'} ${url}`}</output>
    </>
  ),
}));
vi.mock('./steps/CreateAdminStep', () => ({
  CreateAdminStep: ({
    onSuccess,
    onSetupClosed,
    isOverwrite,
  }: {
    onSuccess: () => void;
    onSetupClosed: () => void;
    isOverwrite: boolean;
  }) => (
    <>
      <button
        onClick={() => {
          // Like the real step: the new administrator is in the status before the next step opens.
          reportAdmin({});
          onSuccess();
        }}
      >
        {isOverwrite ? 'Replace admin' : 'Create admin'}
      </button>
      <button onClick={onSetupClosed}>Admin refused</button>
    </>
  ),
}));
vi.mock('./steps/VerifyEmailStep', () => ({
  VerifyEmailStep: ({
    isFinished,
    wasRefused,
    onCorrectAdminDetails,
  }: {
    isFinished: boolean;
    wasRefused: boolean;
    onCorrectAdminDetails?: () => void;
  }) => (
    <>
      <p>{isFinished ? 'Setup done' : 'Confirm first'}</p>
      {wasRefused && <p>Admin exists</p>}
      {onCorrectAdminDetails && <button onClick={onCorrectAdminDetails}>Correct admin</button>}
    </>
  ),
}));
/** What the API reports once an account exists. */
function reportAdmin({ available = true, verified = false }) {
  state.status = {
    available,
    stepsCompleted: {
      app: true,
      smtp: true,
      license: available && state.status?.stepsCompleted?.license,
      admin: true,
      adminEmailVerified: verified,
    },
  };
}
const step = (name: string) => screen.getByRole('button', { name: `steps.${name}` });
/** Collapsed panels stay in the document: only the header says which step is open. */
const expectOpen = async (name: string) => {
  await waitFor(() => expect(step(name).getAttribute('aria-expanded')).toBe('true'));
  for (const other of ['app', 'smtp', 'license', 'admin', 'verify']) {
    if (other !== name) expect(step(other).getAttribute('aria-expanded')).toBe('false');
  }
};
const expectLocked = (...locked: string[]) => {
  for (const name of ['app', 'smtp', 'license', 'admin', 'verify']) {
    if (locked.includes(name)) expect(step(name)).toBeDisabled();
    else expect(step(name)).toBeEnabled();
  }
};
function Fixture() {
  return (
    <MemoryRouter initialEntries={['/setup']}>
      <Routes>
        <Route path="/setup" element={<FirstTimeSetupPage />} />
        <Route path="/" element={<div>Home</div>} />
      </Routes>
    </MemoryRouter>
  );
}
function show() {
  return render(<Fixture />);
}
beforeEach(() => {
  state.loading = false;
  state.failed = false;
  state.server = undefined;
  state.languageConfigured = false;
  state.languageLoading = false;
  state.status = { available: true };
});
afterEach(cleanup);
it('waits for the language before it opens the first missing step', async () => {
  state.languageConfigured = true;
  state.languageLoading = true;
  state.status = { available: true, url: 'https://space.example', stepsCompleted: { app: true, smtp: true } };
  show();
  expect(screen.getByText('loading')).toBeTruthy();
  state.languageLoading = false;
  act(() => state.refresh());
  // The license step gets the address for the email, and knows whether it is the open one.
  expect((await screen.findByTestId('license-props')).textContent).toBe('open https://space.example');
  fireEvent.click(screen.getByRole('button', { name: 'steps.app' }));
  expect(screen.getByTestId('license-props').textContent).toBe('closed https://space.example');
});
it('offers another try when the status cannot be loaded, and gives the focus to the wizard afterwards', async () => {
  state.status = undefined;
  state.failed = true;
  show();
  const retry = await screen.findByRole('button', { name: 'loadFailed.retry' });
  expect(screen.getByRole('alert').textContent).toContain('loadFailed.title');
  retry.focus();
  state.failed = false;
  state.status = { available: true };
  act(() => state.refresh());
  await expectOpen('app');
  expect(document.activeElement?.contains(step('app'))).toBe(true);
  expect(document.body).not.toHaveFocus();
});
it('waits for setup status and redirects when setup is unavailable', () => {
  state.loading = true;
  state.status = undefined;
  const view = show();
  expect(screen.getByText('loading')).toBeTruthy();
  view.unmount();
  state.loading = false;
  state.status = { available: false };
  show();
  expect(screen.getByText('Home')).toBeTruthy();
});
it('progresses through all five steps and allows correcting the administrator', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Save URL first-time-setup' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save SMTP' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Create admin' }));
  // Opened at once: without a moment in which the open step is locked.
  expect(step('verify')).toBeEnabled();
  expect(step('verify').getAttribute('aria-expanded')).toBe('true');
  expectLocked('app', 'smtp', 'license');
  fireEvent.click(await screen.findByRole('button', { name: 'Correct admin' }));
  await expectOpen('admin');
  fireEvent.click(await screen.findByRole('button', { name: 'Replace admin' }));
  await expectOpen('verify');
});
it('resumes at the last step once the administrator exists, also without a license', async () => {
  state.languageConfigured = true;
  state.status = {
    available: true,
    stepsCompleted: { app: true, smtp: true, license: false, admin: true, adminEmailVerified: false },
  };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Correct admin' }));
  await expectOpen('admin');
  expectLocked('app', 'smtp', 'license');
});
it('keeps the last step open when an in-progress setup completes on the server, without a correction', async () => {
  reportAdmin({});
  show();
  expect(await screen.findByRole('button', { name: 'Correct admin' })).toBeTruthy();
  expect(screen.getByText('Confirm first')).toBeTruthy();
  reportAdmin({ available: false, verified: true });
  act(() => state.refresh());
  expect(screen.queryByText('Home')).toBeNull();
  expect(screen.getByText('Setup done')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Correct admin' })).toBeNull();
  expectLocked('app', 'smtp', 'license', 'admin');
});
it('locks the last step until the administrator exists', async () => {
  state.languageConfigured = true;
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: true } };
  show();
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
  expectLocked('verify');
  fireEvent.click(step('verify'));
  await expectOpen('admin');
});
it('replaces an open correction with the last step when the address is confirmed elsewhere', async () => {
  reportAdmin({});
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Correct admin' }));
  await expectOpen('admin');
  reportAdmin({ available: false, verified: true });
  act(() => state.refresh());
  await expectOpen('verify');
  expect(screen.getByText('Setup done')).toBeTruthy();
  expect(step('admin')).toBeDisabled();
});
it('moves the focus to a step that opens by itself, and leaves it alone on the first load', async () => {
  reportAdmin({});
  show();
  await expectOpen('verify');
  expect(step('verify')).not.toHaveFocus();
  fireEvent.click(await screen.findByRole('button', { name: 'Correct admin' }));
  await expectOpen('admin');
  screen.getByRole('button', { name: 'Replace admin' }).focus();
  reportAdmin({ available: false, verified: true });
  act(() => state.refresh());
  await expectOpen('verify');
  expect(step('verify')).toHaveFocus();
});
it('offers no correction when a second account would be created', async () => {
  reportAdmin({});
  show();
  // Two unconfirmed accounts: the API no longer replaces the first one.
  reportAdmin({ available: false });
  act(() => state.refresh());
  expect(await screen.findByText('Confirm first')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Correct admin' })).toBeNull();
  expect(step('admin')).toBeDisabled();
});
it.each([
  ['a settings step', 'URL refused', {}],
  ['the administrator step', 'Admin refused', { app: true, smtp: true, license: true }],
])('goes to the last step when the API refuses %s because an administrator exists', async (_case, name, steps) => {
  state.languageConfigured = true;
  state.status = { available: true, stepsCompleted: steps };
  show();
  const refused = await screen.findByRole('button', { name });
  const known = state.status;
  reportAdmin({});
  state.server = state.status;
  state.status = known;
  await act(async () => fireEvent.click(refused));
  await expectOpen('verify');
  expect(screen.getByText('Confirm first')).toBeTruthy();
  expect(screen.getByText('Admin exists')).toBeTruthy();
  reportAdmin({ available: false, verified: true });
  act(() => state.refresh());
  expect(screen.getByText('Setup done')).toBeTruthy();
});
it('opens the first missing step when the status no longer knows the administrator', async () => {
  reportAdmin({});
  state.languageConfigured = true;
  show();
  await expectOpen('verify');
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: false } };
  act(() => state.refresh());
  await expectOpen('license');
});
it('tells the email step whether mail settings are stored', async () => {
  show();
  fireEvent.click(step('smtp'));
  fireEvent.click(await screen.findByRole('button', { name: 'Save SMTP' }));
  fireEvent.click(step('smtp'));
  expect(await screen.findByRole('button', { name: 'Save SMTP again' })).toBeTruthy();
});
it('keeps the check mark of the license when the finished setup no longer reports it', async () => {
  const steps = { app: true, smtp: true, license: true, admin: true, adminEmailVerified: false };
  state.status = { available: true, stepsCompleted: steps };
  show();
  const checkMark = () => screen.getByRole('button', { name: 'steps.license' }).querySelector('.text-success');
  expect(checkMark()).not.toBeNull();
  state.status = { available: false, stepsCompleted: { ...steps, license: false, adminEmailVerified: true } };
  act(() => state.refresh());
  expect(checkMark()).not.toBeNull();
});
it('opens the administrator step only after the address, the mail server and the license are stored', async () => {
  state.status = { available: true, stepsCompleted: { smtp: true } };
  show();
  const adminStep = () => screen.getByRole('button', { name: 'steps.admin' });
  fireEvent.click(screen.getByRole('button', { name: 'steps.license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save license' }));
  expect(adminStep()).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Create admin' })).toBeNull();
  // The missing step opens by itself.
  fireEvent.click(await screen.findByRole('button', { name: 'Save URL first-time-setup' }));
  expect(adminStep()).toBeEnabled();
});
it('goes on to the administrator after a reload when the address is already stored', async () => {
  state.languageConfigured = true;
  state.status = { available: true, url: 'https://space.example', stepsCompleted: { app: true, smtp: true } };
  show();
  fireEvent.click(screen.getByRole('button', { name: 'steps.license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save license' }));
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
});
it('still asks for the first step when only the domain of the device is known', async () => {
  state.status = { available: true, url: 'https://device.example', stepsCompleted: { app: true, smtp: true } };
  show();
  expect(await screen.findByRole('button', { name: 'Save URL first-time-setup' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'steps.license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save license' }));
  expect(await screen.findByRole('button', { name: 'Save URL first-time-setup' })).toBeTruthy();
});
it('does not open a finished step again', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Save URL first-time-setup' }));
  fireEvent.click(screen.getByRole('button', { name: 'steps.license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save SMTP' }));
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
});
it('goes on to the administrator without a license, without marking the step as done', async () => {
  state.languageConfigured = true;
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: false } };
  show();
  const licenseStep = screen.getByRole('button', { name: 'steps.license' });
  expect(screen.getByRole('button', { name: 'steps.admin' })).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: 'Skip license' }));
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
  expect(licenseStep.querySelector('.text-success')).toBeNull();
  expect(screen.getByRole('button', { name: 'steps.smtp' }).querySelector('.text-success')).not.toBeNull();
});
it('opens the other missing steps first when the license is skipped early', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'steps.license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Skip license' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save URL first-time-setup' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save SMTP' }));
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
});
it('marks the license step as done when a license arrives, and stays on it', async () => {
  state.languageConfigured = true;
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: false } };
  show();
  expect(await screen.findByRole('button', { name: 'Save license' })).toBeTruthy();
  const { refetchInterval } = state.statusOptions as {
    refetchInterval: (query: { state: { data: unknown } }) => number | false;
  };
  expect(refetchInterval({ state: { data: state.status } })).toBeLessThanOrEqual(10_000);
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: true } };
  // Still asked for: someone else can create the administrator.
  expect(refetchInterval({ state: { data: state.status } })).toBeLessThanOrEqual(10_000);
  act(() => state.refresh());
  expect(screen.getByRole('button', { name: 'steps.license' }).querySelector('.text-success')).not.toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
});
it('opens the license step again when a changed address makes the saved license invalid', async () => {
  state.languageConfigured = true;
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: false } };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Save license' }));
  expect(await screen.findByRole('button', { name: 'Create admin' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'steps.app' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save URL first-time-setup' }));
  // The status after the change arrives when the next step is already open.
  state.status = { available: true, stepsCompleted: { app: true, smtp: true, license: false } };
  act(() => state.refresh());
  expect(await screen.findByRole('button', { name: 'Save license' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'steps.license' }).querySelector('.text-success')).toBeNull();
  expect(screen.getByRole('button', { name: 'steps.admin' })).toBeDisabled();
});
