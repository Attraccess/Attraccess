import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMUNITY_LICENSE_KEY, LICENSE_URL } from '../../../../components/CommunityLicenseButton';
import { LicenseStep } from './index';

type Callbacks = { onSuccess: (data?: unknown) => unknown; onError: (error: Error) => void };
interface Connection {
  enabled: boolean;
  instanceId: string | null;
  connection: string;
}

const state = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), apiError: vi.fn() },
  save: vi.fn(),
  saveCallbacks: undefined as unknown,
  check: vi.fn(),
  checkCallbacks: undefined as unknown,
  connection: undefined as unknown,
  connectionFailed: false,
  connectionOptions: undefined as { enabled: boolean } | undefined,
  licensed: false,
  setQueryData: vi.fn(),
}));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => state.toast }));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({
    invalidateQueries: vi.fn().mockResolvedValue(undefined),
    setQueryData: state.setQueryData,
    getQueryData: () => ({ stepsCompleted: { license: state.licensed } }),
  }),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useApplyFirstTimeSetupSettings: (_key: unknown, callbacks: unknown) => {
    state.saveCallbacks = callbacks;
    return { mutate: state.save, isPending: false };
  },
  useGetFirstTimeSetupLicenseServer: (_client: unknown, _key: unknown, options: { enabled: boolean }) => {
    state.connectionOptions = options;
    return { data: state.connection, isError: state.connectionFailed };
  },
  useCheckFirstTimeSetupLicense: (_key: unknown, callbacks: unknown) => {
    state.checkCallbacks = callbacks;
    return { mutate: state.check, isPending: false };
  },
}));

const connected: Connection = { enabled: true, instanceId: 'inst-1', connection: 'connected-live' };
const props = { isLicensed: false, isActive: true, url: 'https://space.example', onSuccess: vi.fn(), onSkip: vi.fn() };
const press = async (...names: string[]) => {
  const user = userEvent.setup();
  for (const name of names) await user.click(screen.getByRole('button', { name }));
};
const openRequest = async (connection: Connection | undefined) => {
  state.connection = connection;
  const view = render(<LicenseStep {...props} />, { wrapper: MemoryRouter });
  await press('No, commercially', 'No');
  return view;
};
const mail = () => decodeURIComponent(screen.getByRole('link', { name: 'Write email' }).getAttribute('href') ?? '');

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { connection: undefined, connectionFailed: false, licensed: false });
});

describe('LicenseStep', () => {
  it('stores the community license as soon as the terms are accepted', async () => {
    render(<LicenseStep {...props} />, { wrapper: MemoryRouter });
    await press('Yes, private or non-profit');

    expect(screen.getByRole('link', { name: 'Prosperity Public License' })).toHaveAttribute('href', LICENSE_URL);
    expect(state.save).not.toHaveBeenCalled();
    await press('Yes, I qualify');

    expect(state.save).toHaveBeenCalledWith({ body: { app: { licenseKey: COMMUNITY_LICENSE_KEY } } });
    (state.saveCallbacks as Callbacks).onSuccess();
    expect(props.onSuccess).toHaveBeenCalledTimes(1);
  });

  it('marks the saved license as there at once, without waiting for the next status', async () => {
    render(<LicenseStep {...props} />, { wrapper: MemoryRouter });
    await press('Yes, private or non-profit', 'Yes, I qualify');
    (state.saveCallbacks as Callbacks).onSuccess();

    const update = state.setQueryData.mock.calls[0][1] as (status: unknown) => unknown;
    const steps = { app: true, smtp: true, license: false, admin: false };
    expect(update({ available: true, stepsCompleted: steps })).toEqual({
      available: true,
      stepsCompleted: { ...steps, license: true },
    });
    expect(update(undefined)).toBeUndefined();
  });

  it('stores a pasted key, and shows why an invalid one was refused', async () => {
    render(<LicenseStep {...props} />, { wrapper: MemoryRouter });
    await press('No, commercially', 'Yes, enter key');
    expect(screen.getByRole('button', { name: 'Save license' })).toBeDisabled();
    await userEvent.setup().type(screen.getByLabelText(/License key/), ' my-key ');
    await press('Save license');

    expect(state.save).toHaveBeenCalledWith({ body: { app: { licenseKey: 'my-key' } } });
    const refused = new Error('LICENSE_KEY_INVALID');
    (state.saveCallbacks as Callbacks).onError(refused);
    expect(state.toast.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refused }));
    expect(props.onSuccess).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/License key/)).toHaveValue(' my-key ');
  });

  it('goes back one question at a time and moves the focus along', async () => {
    const { container } = render(<LicenseStep {...props} />, { wrapper: MemoryRouter });
    await press('No, commercially');
    expect(container.querySelector('[data-part="keyQuestion"]')).toHaveFocus();
    await press('No', 'Back', 'Back');
    expect(screen.getByText(/privately or for a non-profit/)).toBeInTheDocument();
  });

  it('shows the Instance ID and a filled-in mail, and waits for the license', async () => {
    await openRequest(connected);

    expect(screen.getByText('inst-1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Instance ID' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for your license…');
    expect(mail()).toContain('Instance ID: inst-1');
    expect(mail()).toContain('Address: https://space.example');
  });

  it('checks again on request and says when there is no license yet', async () => {
    await openRequest(connected);
    await press('Check again');
    expect(state.check).toHaveBeenCalled();

    await (state.checkCallbacks as Callbacks).onSuccess(connected);
    expect(state.toast.info).toHaveBeenCalledWith(expect.objectContaining({ title: 'No license yet' }));

    state.toast.info.mockClear();
    state.licensed = true;
    await (state.checkCallbacks as Callbacks).onSuccess(connected);
    expect(state.toast.info).not.toHaveBeenCalled();
  });

  it('with the license server off: no Instance ID, no waiting, a key instead', async () => {
    await openRequest({ enabled: false, instanceId: null, connection: 'disabled' });

    expect(screen.getByText('The license server is switched off')).toBeInTheDocument();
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

    expect(screen.getByText('The license server cannot be reached')).toBeInTheDocument();
    expect(screen.getByText('inst-1')).toBeInTheDocument();
    expect(screen.queryByText('Waiting for your license…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enter key' })).toBeInTheDocument();
  });

  it('while the instance registers: says that it connects, not an error', async () => {
    await openRequest({ enabled: true, instanceId: null, connection: 'registering' });

    expect(screen.getByRole('status')).toHaveTextContent('Connecting to the license server.');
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

  it('replaces whatever is showing once a license is there, and waits for "Next"', async () => {
    const view = await openRequest(connected);
    view.rerender(<LicenseStep {...props} isLicensed />);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('License received'));
    expect(screen.queryByText('Waiting for your license…')).toBeNull();
    expect(props.onSuccess).not.toHaveBeenCalled();
    await press('Next');
    expect(props.onSuccess).toHaveBeenCalledTimes(1);
  });
});
