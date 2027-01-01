import '@testing-library/jest-dom/vitest';
import {
  ApiError,
  UseGetFirstTimeSetupLicenseServerKeyFn,
  UseGetFirstTimeSetupStatusKeyFn,
} from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMUNITY_LICENSE_KEY, LICENSE_URL } from '../../../../components/CommunityLicenseButton';
import en from './en.json';
import { LicenseStep } from './index';

type Callbacks = { onSuccess: (data?: unknown) => unknown; onError: (error: Error) => void };
interface Connection {
  enabled: boolean;
  instanceId: string | null;
  connection: string;
}

const state = vi.hoisted(() => ({
  save: vi.fn(),
  saving: false,
  saveCallbacks: undefined as unknown,
  saveError: null as Error | null,
  check: vi.fn(),
  checkCallbacks: undefined as unknown,
  connection: undefined as unknown,
  connectionFailed: false,
  connectionError: null as Error | null,
  connectionOptions: undefined as { enabled: boolean; refetchInterval: number } | undefined,
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useApplyFirstTimeSetupSettings: (_key: unknown, callbacks: unknown) => {
    state.saveCallbacks = callbacks;
    return { mutate: state.save, isPending: state.saving, error: state.saveError };
  },
  useGetFirstTimeSetupLicenseServer: (_client: unknown, _key: unknown, options: typeof state.connectionOptions) => {
    state.connectionOptions = options;
    return {
      data: state.connection,
      error: state.connectionError,
      isFetchedAfterMount: !!state.connection || state.connectionFailed,
    };
  },
  useCheckFirstTimeSetupLicense: (_key: unknown, callbacks: unknown) => {
    state.checkCallbacks = callbacks;
    return { mutate: state.check, isPending: false };
  },
}));

const apiError = (status: number, message: string) =>
  new ApiError(
    { method: 'POST', url: '/' },
    { url: '/', ok: false, status, statusText: '', body: { message, statusCode: status } },
    message,
  );
const connected: Connection = { enabled: true, instanceId: 'inst-1', connection: 'connected-live' };
const props = {
  isLicensed: false,
  isActive: true,
  url: 'https://space.example',
  onSuccess: vi.fn(),
  onSkip: vi.fn(),
  onSetupClosed: vi.fn(),
};
let queryClient: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);
/** The setup status in the cache, with the answer the next request gets. */
const setupStatus = async (license: boolean, next = license) => {
  const status = (value: boolean) => ({ available: true, stepsCompleted: { app: true, license: value } });
  const queryFn = vi.fn().mockResolvedValueOnce(status(license)).mockResolvedValue(status(next));
  const observer = new QueryObserver(queryClient, { queryKey: UseGetFirstTimeSetupStatusKeyFn(), queryFn });
  observer.subscribe(() => undefined);
  await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(cachedLicense()).toBe(license));
  return queryFn;
};
const cachedLicense = () =>
  queryClient.getQueryData<{ stepsCompleted: { license: boolean } }>(UseGetFirstTimeSetupStatusKeyFn())?.stepsCompleted
    .license;
const announced = (text: string) =>
  expect(screen.getAllByRole('status').map((region) => region.textContent)).toContainEqual(
    expect.stringContaining(text),
  );
const press = async (...names: string[]) => {
  const user = userEvent.setup();
  for (const name of names) await user.click(screen.getByRole('button', { name }));
};
const openRequest = async (connection: Connection | undefined) => {
  state.connection = connection;
  const view = render(<LicenseStep {...props} />, { wrapper });
  await press('No, any other use', 'No');
  return view;
};
const mail = () => decodeURIComponent(screen.getByRole('link', { name: 'Write email' }).getAttribute('href') ?? '');

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { connection: undefined, connectionFailed: false, connectionError: null });
  Object.assign(state, { saving: false, saveError: null, saveCallbacks: undefined });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe('LicenseStep', () => {
  it('stores the community license as soon as the terms are accepted', async () => {
    render(<LicenseStep {...props} />, { wrapper });
    await press('Yes, private or small non-profit');

    expect(screen.getByRole('link', { name: 'Prosperity Public License' })).toHaveAttribute('href', LICENSE_URL);
    const summary = within(screen.getByRole('list', { name: 'The terms in short' }));
    const { title: _title, ...points } = en.community.summary;
    expect(summary.getAllByRole('listitem').map((item) => item.textContent)).toEqual(Object.values(points));
    expect(screen.getByText(/This is only a summary/)).toBeInTheDocument();
    await press('Back', 'Yes, private or small non-profit');
    expect(state.save).not.toHaveBeenCalled();
    await press('Yes, I qualify');

    expect(state.save).toHaveBeenCalledWith({ body: { app: { licenseKey: COMMUNITY_LICENSE_KEY } } });
    (state.saveCallbacks as Callbacks).onSuccess();
    expect(props.onSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not store the license twice or go back while it is being saved', async () => {
    state.saving = true;
    render(<LicenseStep {...props} />, { wrapper });
    await press('Yes, private or small non-profit');
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await press('Yes, I qualify');
    expect(state.save).not.toHaveBeenCalled();
  });

  it('marks the saved license as there at once, without waiting for the next status', async () => {
    const requests = await setupStatus(false, true);
    // The step after the save must already see the license, also while the API restarts.
    const onSuccess = vi.fn(() => expect(cachedLicense()).toBe(true));
    render(<LicenseStep {...props} onSuccess={onSuccess} />, { wrapper });
    await press('Yes, private or small non-profit', 'Yes, I qualify');
    act(() => void (state.saveCallbacks as Callbacks).onSuccess());

    expect(onSuccess).toHaveReturnedTimes(1);
    await waitFor(() => expect(requests).toHaveBeenCalledTimes(2));
  });

  it('stores a pasted key, and shows why an invalid one was refused', async () => {
    const view = render(<LicenseStep {...props} />, { wrapper });
    await press('No, any other use', 'Yes, enter key');
    expect(screen.getByRole('button', { name: 'Save license' })).toBeDisabled();
    await userEvent.setup().type(screen.getByLabelText(/License key/), ' my-key ');
    await press('Save license');

    expect(state.save).toHaveBeenCalledWith({ body: { app: { licenseKey: 'my-key' } } });
    const refused = apiError(400, 'LICENSE_KEY_INVALID');
    state.saveError = refused;
    (state.saveCallbacks as Callbacks).onError(refused);
    view.rerender(<LicenseStep {...props} />);
    expect(screen.getByRole('alert')).not.toHaveTextContent('LICENSE_KEY_INVALID');
    expect(props.onSetupClosed).not.toHaveBeenCalled();
    expect(props.onSuccess).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/License key/)).toHaveValue(' my-key ');
  });

  it('goes back one question at a time and moves the focus along', async () => {
    const { container } = render(<LicenseStep {...props} />, { wrapper });
    // Not when the step first shows: the wizard may open with another one.
    expect(document.body).toHaveFocus();
    await press('No, any other use');
    expect(container.querySelector('[data-part="keyQuestion"]')?.parentElement).toHaveFocus();
    await press('No', 'Back', 'Back');
    expect(screen.getByText(en.use.question)).toBeInTheDocument();
  });

  it('shows the Instance ID and a filled-in mail, and waits for the license', async () => {
    await openRequest(connected);

    expect(screen.getByText('inst-1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Instance ID' })).toBeInTheDocument();
    announced('Write to contact@attraccess.com and include your Instance ID, also if you only want to evaluate');
    announced('Waiting for your license…');
    expect(state.connectionOptions?.refetchInterval).toBeLessThanOrEqual(10_000);
    expect(mail()).toContain('Instance ID: inst-1');
    expect(mail()).toContain('Address: https://space.example');
  });

  it('checks again on request and says when there is no license yet', async () => {
    await setupStatus(false);
    await openRequest(connected);
    await press('Check again');
    expect(state.check).toHaveBeenCalled();

    await act(async () => void (await (state.checkCallbacks as Callbacks).onSuccess(connected)));
    announced('No license yet');
    expect(queryClient.getQueryData(UseGetFirstTimeSetupLicenseServerKeyFn())).toEqual(connected);
  });

  it('reads the setup status again before it says that there is no license', async () => {
    await setupStatus(false, true);
    await openRequest(connected);
    await act(async () => void (await (state.checkCallbacks as Callbacks).onSuccess(connected)));
    expect(cachedLicense()).toBe(true);
    expect(screen.queryByText('No license yet')).not.toBeInTheDocument();
  });

  it('tells an unreachable license server from an Attraccess that does not answer', async () => {
    const requests = await setupStatus(false);
    const view = await openRequest(connected);
    const callbacks = state.checkCallbacks as Callbacks;
    const unreachable = { ...connected, connection: 'unreachable' };
    await act(async () => void (await callbacks.onSuccess(unreachable)));
    expect(queryClient.getQueryData(UseGetFirstTimeSetupLicenseServerKeyFn())).toEqual(unreachable);
    state.connection = unreachable;
    view.rerender(<LicenseStep {...props} />);
    announced('The license server cannot be reached');
    announced('The license server did not answer');
    expect(screen.queryByText('No license yet')).not.toBeInTheDocument();

    state.connection = connected;
    view.rerender(<LicenseStep {...props} />);
    expect(screen.queryByText('The license server did not answer')).not.toBeInTheDocument();

    act(() => callbacks.onError(new Error('Bad gateway')));
    announced('The connection to the license server could not be checked');
    // The check may have fetched the license whose restart cut the answer off.
    await waitFor(() => expect(requests).toHaveBeenCalledTimes(3));
  });

  const closed = apiError(403, 'First-time setup is no longer available');

  it.each([
    ['community license', ['Yes, private']],
    ['key', ['No, any other use', 'Yes, enter key']],
  ])('leaves the step when saving a %s shows that the setup was finished elsewhere', async (_case, buttons) => {
    render(<LicenseStep {...props} />, { wrapper });
    for (const name of buttons) await userEvent.setup().click(screen.getByRole('button', { name: new RegExp(name) }));
    act(() => (state.saveCallbacks as Callbacks).onError(closed));
    expect(props.onSetupClosed).toHaveBeenCalledOnce();
  });

  it('shows on the page why the community license could not be stored', async () => {
    state.saveError = apiError(500, 'broken');
    render(<LicenseStep {...props} />, { wrapper });
    await userEvent.setup().click(screen.getByRole('button', { name: /Yes, private/ }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('leaves the step when reading the connection shows that the setup was finished elsewhere', async () => {
    const view = await openRequest(connected);
    state.connectionError = closed;
    view.rerender(<LicenseStep {...props} />);
    expect(props.onSetupClosed).toHaveBeenCalledOnce();
  });

  it('leaves the step when "Check again" shows that the setup was finished elsewhere', async () => {
    await openRequest(connected);
    act(() => (state.checkCallbacks as Callbacks).onError(closed));
    expect(props.onSetupClosed).toHaveBeenCalledOnce();
    expect(screen.queryByText('The connection to the license server could not be checked')).not.toBeInTheDocument();
  });

  it('goes back from the key form to the question it was opened from', async () => {
    render(<LicenseStep {...props} />, { wrapper });
    await press('No, any other use', 'Yes, enter key', 'Back');
    expect(screen.getByText('Do you already have a license key?')).toBeInTheDocument();
  });

  it('with the license server off: no Instance ID, no waiting, a key instead', async () => {
    await openRequest({ enabled: false, instanceId: null, connection: 'disabled' });

    announced('The license server is switched off');
    announced('Write to contact@attraccess.com. You receive a license key by email');
    expect(screen.queryByText('Instance ID')).toBeNull();
    expect(screen.queryByText('Waiting for your license…')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
    expect(mail()).not.toMatch(/Instance ID|null/);
    await press('Enter key');
    expect(screen.getByRole('button', { name: 'Save license' })).toBeInTheDocument();
    // Back to where the form was opened.
    await press('Back');
    expect(screen.getByText('The license server is switched off')).toBeInTheDocument();
  });

  it('with the license server unreachable: keeps the known Instance ID and offers to check again', async () => {
    await openRequest({ enabled: true, instanceId: 'inst-1', connection: 'unreachable' });

    announced('The license server cannot be reached');
    expect(mail()).toContain('Instance ID: inst-1');
    expect(screen.getByText('inst-1')).toBeInTheDocument();
    expect(screen.queryByText('Waiting for your license…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enter key' })).toBeInTheDocument();
  });

  it('with a license server that was never reached: everything but the Instance ID', async () => {
    await openRequest({ enabled: true, instanceId: null, connection: 'unreachable' });

    expect(screen.queryByText('Instance ID')).toBeNull();
    expect(mail()).not.toMatch(/Instance ID|null/);
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enter key' })).toBeInTheDocument();
  });

  it('while the instance registers: says that it connects, not an error', async () => {
    await openRequest({ enabled: true, instanceId: null, connection: 'registering' });

    announced('Connecting to the license server.');
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Write email' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue without a license' })).toBeInTheDocument();
  });

  it('still lets go on when the connection cannot be read, for example while the server restarts', async () => {
    state.connectionFailed = true;
    await openRequest(undefined);
    expect(screen.getByRole('button', { name: 'Enter key' })).toBeInTheDocument();
    await press('Continue without a license');
    expect(props.onSkip).toHaveBeenCalledTimes(1);
  });

  it('asks for the connection only while the step is open', async () => {
    const view = await openRequest(connected);
    expect(state.connectionOptions?.enabled).toBe(true);
    view.rerender(<LicenseStep {...props} isActive={false} />);
    expect(state.connectionOptions?.enabled).toBe(false);
  });

  it.each([
    ['another field has it', true],
    ['another step is open', false],
  ])('leaves the focus alone when a license arrives while %s', (_case, isActive) => {
    const ui = (isLicensed: boolean) => (
      <>
        <input aria-label="Other field" />
        <LicenseStep {...props} isActive={isActive} isLicensed={isLicensed} />
      </>
    );
    const view = render(ui(false), { wrapper });
    if (isActive) screen.getByLabelText('Other field').focus();
    const focused = document.activeElement;
    view.rerender(ui(true));
    expect(document.activeElement).toBe(focused);
  });

  it('replaces whatever is showing once a license is there, and waits for "Next"', async () => {
    const view = await openRequest(connected);
    screen.getByRole('button', { name: 'Check again' }).focus();
    const region = screen.getAllByRole('status')[0];
    view.rerender(<LicenseStep {...props} isLicensed />);

    // The live region was there before its text, and the focus of the removed button moves to the new content.
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent('License received');
    expect(region.parentElement).toHaveFocus();
    expect(screen.queryByText('Waiting for your license…')).toBeNull();
    expect(props.onSuccess).not.toHaveBeenCalled();
    await press('Next');
    expect(props.onSuccess).toHaveBeenCalledTimes(1);
  });
});
