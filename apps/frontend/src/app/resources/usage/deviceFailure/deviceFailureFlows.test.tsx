import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FormFieldType, type ResourceUsage } from '@attraccess/react-query-client';
import * as sdk from '@attraccess/react-query-client/sdk';
import { MySessionsWidget } from '../../../dashboard/widgets/MySessionsWidget';
import { useQrCodeAction } from '../../details/useQrCodeAction';
import { ActiveSessionDisplay } from '../components/ActiveSessionDisplay';
import { OtherUserSessionDisplay } from '../components/OtherUserSessionDisplay';
import { ParallelSessionsDisplay } from '../components/ParallelSessionsDisplay';
import { StartSessionControls } from '../components/StartSessionControls';
import { createMockResource } from '../../../../test-utils/fixtures';
import { sdkResult } from '../../../../test-utils/sdk-mock';

// Every place that starts or ends a session, with the real hooks, dialogs and texts.
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, isAuthenticated: true, hasPermission: () => true }),
}));
vi.mock('../../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('../components/ActiveSessionDisplay/flowButtons', () => ({ FlowButtons: () => null }));
vi.mock('../components/ActiveSessionDisplay/SessionProjectSection', () => ({ SessionProjectSection: () => null }));
vi.mock('../../../../components/projectsSelect', () => ({ ProjectsSelect: () => null }));

const START = '2026-12-01T10:00:00.000Z';
const sessionOf = (userId: number) =>
  ({ id: 40, userId, startTime: START, user: { id: userId, username: `user${userId}` } }) as ResourceUsage;
const deviceFailure = {
  status: 503,
  body: {
    code: 'DEVICE_ACTION_FAILED',
    failureKind: 'transport-dispatch',
    deviceName: 'Saw plug',
    usageId: 40,
    canForceEnd: false,
  },
};

function QrLink() {
  return useQrCodeAction({ resourceId: 7 }).confirmationDialog;
}
const active = <ActiveSessionDisplay resourceId={7} usageId={40} startTime={START} />;
const other = <OtherUserSessionDisplay resourceId={7} />;
const parallel = (userId: number) => (
  <ParallelSessionsDisplay resourceId={7} usages={[sessionOf(userId)]} activeSessionCount={1} maxParallelSessions={3} />
);

/** Shows `element` while the session of `userId` runs. */
function show(element: ReactElement, userId = 2, action?: string) {
  const usage = sessionOf(userId);
  vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage, usages: [usage] }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/resources/7${action ? `?action=${action}` : ''}`]}>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const pressAll = async (names: string[]) => {
  for (const name of names) await press(name);
};
const useMachine = (overrides = {}) =>
  vi
    .mocked(sdk.getOneResourceById)
    .mockResolvedValue(sdkResult(createMockResource({ id: 7, name: 'Saw', allowTakeOver: true, ...overrides })));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  useMachine();
  vi.mocked(sdk.getAllResources).mockResolvedValue(sdkResult({ data: [{ id: 7, name: 'Saw' }], total: 1 }));
  vi.mocked(sdk.resourceFormsGetRequirements).mockResolvedValue(sdkResult([]));
  vi.mocked(sdk.resourceUsageCanControl).mockResolvedValue(sdkResult({ canControl: true }));
  vi.mocked(sdk.resourceUsageStartReadiness).mockResolvedValue(sdkResult({ ready: true, reasons: [] }));
  vi.mocked(sdk.resourceUsageStartBlocked).mockResolvedValue(sdkResult({ blocked: false }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OTHER_STEPS = ["Stop user2's session…", 'Stop session'];
const PARALLEL_STEPS = ['End session of user2', 'Confirm'];

it.each<[string, ReactElement, number, string[], string?]>([
  ['the own session', active, 1, ['End Session']],
  ["another person's session", other, 2, OTHER_STEPS],
  ['the list of parallel sessions', parallel(2), 2, PARALLEL_STEPS],
  ['a QR code', <QrLink />, 1, [], 'stop'],
  ['the dashboard', <MySessionsWidget size="medium" isPreview={false} />, 1, ['Stop Saw', 'Stop']],
])(
  'opens the dialog for a failed end from %s, without an error toast',
  async (_place, element, userId, steps, action) => {
    vi.mocked(sdk.resourceUsageEndSession).mockRejectedValue(deviceFailure as never);
    show(element, userId, action);
    await pressAll(steps);

    const dialog = await screen.findByRole('dialog', { name: /^Session (on Saw )?not ended$/ });
    expect(dialog).toHaveTextContent('The device “Saw plug” did not answer, so the session is still running.');
    // The dialog replaces the one that asked for the notes or a confirmation.
    await waitFor(() => expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.apiError).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  },
);

it.each<[string, ReactElement, number, string[], boolean]>([
  ['not for the own session', active, 1, ['End Session'], false],
  ['not for the own session in the parallel list', parallel(1), 1, ['End session of user1', 'Confirm'], false],
  ["for another person's session", other, 2, OTHER_STEPS, true],
  ["for another person's session in the parallel list", parallel(2), 2, PARALLEL_STEPS, true],
])('offers to skip the end form %s', async (_case, element, userId, steps, canSkip) => {
  const form = { id: 3, name: 'Cleaning', fields: [{ id: 1, name: 'Clean?', type: FormFieldType.TEXT }] };
  vi.mocked(sdk.resourceFormsGetRequirements).mockResolvedValue(sdkResult([form]));
  const end = vi.mocked(sdk.resourceUsageEndSession).mockResolvedValue(sdkResult({ id: 40 }));
  show(element, userId);
  await pressAll(steps);
  await screen.findByRole('button', { name: 'Submit forms' });

  expect(screen.queryAllByRole('button', { name: 'Skip form' })).toHaveLength(canSkip ? 1 : 0);
  if (!canSkip) return;
  await press('Skip form');
  await waitFor(() => expect(end).toHaveBeenCalledOnce());
  expect(end.mock.calls[0][0].body).toMatchObject({ usageId: 40, skipForms: true });
});

const NOT_STARTED = {
  title: 'Session not started',
  description: 'The device “Saw plug” did not answer, so the session was not started.',
};
it.each<[string, ReactElement, string[], string?]>([
  ['the start button', <StartSessionControls resourceId={7} />, ['Start Using Resource']],
  ['a takeover', other, ['Takeover Resource']],
  ['a QR code', <QrLink />, [], 'start'],
  ['a QR code that takes over', <QrLink />, [], 'startAndTakeover'],
])('says that a device kept the session from starting after %s', async (_place, element, steps, action) => {
  vi.mocked(sdk.resourceUsageStartSession).mockRejectedValue(deviceFailure as never);
  show(element, 2, action);
  await pressAll(steps);
  await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(NOT_STARTED));
  expect(toast.apiError).not.toHaveBeenCalled();
});

it.each([
  ['Lock', 'lockDoor', false],
  ['Unlock', 'unlockDoor', false],
  ['Unlatch', 'unlatchDoor', false],
  ['Open', 'openDoor', true],
] as const)(
  'speaks of the door, not of a session, when "%s" fails on a device',
  async (name, operation, accessOnly) => {
    useMachine({ type: 'door', separateUnlockAndUnlatch: true, accessOnly });
    vi.mocked(sdk[operation]).mockRejectedValue(deviceFailure as never);
    show(<StartSessionControls resourceId={7} />);
    await press(name);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith({
        title: 'Door action failed',
        description: 'The device “Saw plug” did not answer. Please check the door and try again.',
      }),
    );
    expect(toast.apiError).not.toHaveBeenCalled();
  },
);
