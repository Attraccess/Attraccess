import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  FormFieldType,
  SupervisionMode,
  type Resource,
  type ResourceUsage,
} from '@attraccess/react-query-client';
import * as sdk from '@attraccess/react-query-client/sdk';
import { ActiveSessionDisplay } from './components/ActiveSessionDisplay';
import { OtherUserSessionDisplay } from './components/OtherUserSessionDisplay';
import { ParallelSessionsDisplay } from './components/ParallelSessionsDisplay';
import { StartSessionControls } from './components/StartSessionControls';
import { LinkStartContext } from './hooks/LinkStartContext';
import { createMockResource } from '../../../test-utils/fixtures';
import { sdkResult } from '../../../test-utils/sdk-mock';

// Progress, double presses and kept notes of every place that starts or ends a session, with the real hooks.
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, isAuthenticated: true, hasPermission: () => true }),
}));
vi.mock('../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));
vi.mock('./components/ActiveSessionDisplay/flowButtons', () => ({ FlowButtons: () => null }));
vi.mock('./components/ActiveSessionDisplay/SessionProjectSection', () => ({ SessionProjectSection: () => null }));
vi.mock('../../../components/projectsSelect', () => ({ ProjectsSelect: () => null }));

const START = '2026-12-01T10:00:00.000Z';
const sessionOf = (userId: number, id = 40, startTime = START) =>
  ({ id, userId, startTime, user: { id: userId, username: `user${userId}` } }) as ResourceUsage;
const active = <ActiveSessionDisplay resourceId={7} usageId={40} startTime={START} />;
const other = <OtherUserSessionDisplay resourceId={7} />;
const parallel = (
  <ParallelSessionsDisplay
    resourceId={7}
    usages={[sessionOf(2), sessionOf(3, 41)]}
    activeSessionCount={2}
    maxParallelSessions={3}
  />
);
const start = <StartSessionControls resourceId={7} />;

function show(element: ReactElement, userId = 2, usage = sessionOf(userId)) {
  vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage, usages: [usage] }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

type Step = [role: 'button' | 'menuitem', name: string | RegExp];
async function run(steps: Step[]) {
  for (const [role, name] of steps) await userEvent.click(await screen.findByRole(role, { name }));
}
const button = (name: string | RegExp): Step => ['button', name];
const item = (name: string): Step => ['menuitem', name];

const requirements = () => vi.mocked(sdk.resourceFormsGetRequirements);
const begin = () => vi.mocked(sdk.resourceUsageStartSession);
const end = () => vi.mocked(sdk.resourceUsageEndSession);
const form = { id: 3, name: 'Cleaning', fields: [{ id: 1, name: 'Clean?', type: FormFieldType.TEXT }] };
const apiError = (status: number, body: object) =>
  new ApiError({ method: 'POST', url: '' }, { url: '', ok: false, status, statusText: '', body }, 'Refused');
const refusal = () => apiError(400, { message: 'ResourceInUseError' });
const useResource = (overrides: Partial<Resource> = {}) =>
  vi.mocked(sdk.getOneResourceById).mockResolvedValue(
    sdkResult(
      createMockResource({
        id: 7,
        name: 'Saw',
        allowTakeOver: true,
        askMaintenanceCheckOnSessionEnd: false,
        ...overrides,
      }),
    ),
  );
/** A forms request that the test answers when it wants to. */
function holdForms() {
  let reject!: (error: Error) => void;
  requirements().mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }) as never,
  );
  return () => act(async () => reject(new TypeError('offline')));
}
const notesBox = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Session Notes' });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  useResource();
  vi.mocked(sdk.canManageMaintenance).mockResolvedValue(sdkResult({ canManage: false }));
  requirements().mockResolvedValue(sdkResult([]));
  vi.mocked(sdk.resourceUsageStartReadiness).mockResolvedValue(sdkResult({ ready: true, reasons: [] }));
  vi.mocked(sdk.resourceUsageStartBlocked).mockResolvedValue(sdkResult({ blocked: false }));
  end().mockResolvedValue(sdkResult({ id: 40 }));
  begin().mockResolvedValue(sdkResult({ id: 41 }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const END = 'End Session';
const TAKEOVER = 'Takeover Resource';
const STOP = "Stop user2's session…";
const START_NOW = 'Start Using Resource';
const endWithNotes: Step[] = [button('Alternative Session End'), item('End with Notes')];
const startWithNotes: Step[] = [button('Alternative Session Start'), item('Start with Notes')];
const takeoverWithNotes: Step[] = [button('Alternative takeover options'), item('Takeover with Notes')];
const stopWithNotes: Step[] = [
  button('Alternative stop other user session options'),
  item('Stop other user session with Notes'),
];
const parallelEnd: Step[] = [button('End session of user2')];

const isPending = (element: HTMLElement) => element.getAttribute('data-pending') === 'true';

describe('while the forms load', () => {
  it.each<[string, ReactElement, number, Step[], string]>([
    ['Start', start, 1, [], START_NOW],
    ['End', active, 1, [], END],
    ['Take over', other, 2, [], TAKEOVER],
  ])('shows %s as pending until the flow is over', async (_case, element, userId, before, name) => {
    const fail = holdForms();
    show(element, userId);
    await run(before);
    const pressed = await screen.findByRole('button', { name });
    await userEvent.click(pressed);
    await waitFor(() => expect(isPending(pressed)).toBe(true));
    await fail();
    await waitFor(() => expect(isPending(pressed)).toBe(false));
  });

  it('shows the force-end as pending, and only it', async () => {
    const fail = holdForms();
    show(other);
    await run([button(STOP), button('Stop session')]);
    const pressed = screen.getByRole('button', { name: STOP, hidden: true });
    await waitFor(() => expect(isPending(pressed)).toBe(true));
    expect(isPending(screen.getByRole('button', { name: TAKEOVER, hidden: true }))).toBe(false);
    await fail();
    await waitFor(() => expect(isPending(pressed)).toBe(false));
  });

  it.each<[string, ReactElement, number, Step[]]>([
    ['start', start, 1, startWithNotes],
    ['end', active, 1, endWithNotes],
    ['takeover', other, 2, takeoverWithNotes],
    ['force-end', other, 2, stopWithNotes],
    ['parallel-list end', parallel, 1, parallelEnd],
  ])('shows the notes dialog of a %s as processing', async (_case, element, userId, steps) => {
    const fail = holdForms();
    show(element, userId);
    await run([...steps, button('Confirm')]);
    const processing = await screen.findByRole('button', { name: 'Processing...' });
    expect((processing as HTMLButtonElement).disabled).toBe(true);
    await fail();
    expect(await screen.findByRole('button', { name: 'Confirm' })).toBeTruthy();
  });

  it('offers no second flow in the same card', async () => {
    const fail = holdForms();
    show(other);
    await run([button(TAKEOVER), button(STOP)]);
    expect(screen.getByRole('button', { name: STOP })).toBeDisabled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    for (const [, name] of [takeoverWithNotes[0], stopWithNotes[0]]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(requirements()).toHaveBeenCalledOnce();
    await fail();
    expect(toast.error).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: STOP })).toBeEnabled();
  });

  it.each<[string, ReactElement, string, Step]>([
    ['Start', start, START_NOW, startWithNotes[0]],
    ['End', active, END, endWithNotes[0]],
  ])('offers no notes dialog next to a pending %s', async (_case, element, name, [, menu]) => {
    const fail = holdForms();
    show(element, 1);
    await run([button(name)]);
    await waitFor(() => expect(screen.getByRole('button', { name: menu })).toBeDisabled());
    await fail();
    await waitFor(() => expect(screen.getByRole('button', { name: menu })).toBeEnabled());
  });

  it('keeps the notes dialog open and its text as it was sent', async () => {
    const fail = holdForms();
    show(other);
    await run(takeoverWithNotes);
    await userEvent.type(notesBox(), 'Blade');
    await run([button('Confirm')]);
    await screen.findByRole('button', { name: 'Processing...' });
    await userEvent.type(notesBox(), ' is blunt');
    await userEvent.keyboard('{Escape}');
    expect(notesBox().value).toBe('Blade');
    await fail();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('offers neither takeover nor stop while a QR link starts the resource', async () => {
    show(<LinkStartContext.Provider value={true}>{other}</LinkStartContext.Provider>);
    expect(isPending(await screen.findByRole('button', { name: TAKEOVER }))).toBe(true);
    expect(screen.getByRole('button', { name: STOP })).toBeDisabled();
  });
});

describe('two presses before React renders', () => {
  const twice = async (name: string) => {
    const pressed = await screen.findByRole('button', { name });
    act(() => {
      fireEvent.click(pressed);
      fireEvent.click(pressed);
    });
  };
  const places: [string, ReactElement, number, Step[], string, typeof begin | typeof end][] = [
    ['Start', start, 1, [], START_NOW, begin],
    ['Start with notes', start, 1, startWithNotes, 'Confirm', begin],
    ['End', active, 1, [], END, end],
    ['End with notes', active, 1, endWithNotes, 'Confirm', end],
    ['Take over', other, 2, [], TAKEOVER, begin],
    ['Takeover with notes', other, 2, takeoverWithNotes, 'Confirm', begin],
    ['a force-end', other, 2, [button(STOP)], 'Stop session', end],
    ['a force-end with notes', other, 2, stopWithNotes, 'Confirm', end],
    ['the parallel list', parallel, 1, parallelEnd, 'Confirm', end],
  ];

  it.each(places)('ask once and report once after %s', async (_case, element, userId, before, name) => {
    requirements().mockRejectedValue(new TypeError('offline'));
    show(element, userId);
    await run(before);
    await twice(name);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(requirements()).toHaveBeenCalledOnce();
    expect(toast.error).toHaveBeenCalledOnce();
  });

  it.each(places)('send one request after %s', async (_case, element, userId, before, name, sent) => {
    show(element, userId);
    await run(before);
    await twice(name);
    await waitFor(() => expect(sent()).toHaveBeenCalled());
    await act(async () => undefined);
    expect(requirements()).toHaveBeenCalledOnce();
    expect(sent()).toHaveBeenCalledOnce();
  });
});

describe('session notes', () => {
  const places: [string, ReactElement, number, Step[], typeof begin | typeof end][] = [
    ['a start', start, 1, startWithNotes, begin],
    ['an end', active, 1, endWithNotes, end],
    ['a takeover', other, 2, takeoverWithNotes, begin],
    ['a force-end', other, 2, stopWithNotes, end],
    ['an end from the parallel list', parallel, 1, parallelEnd, end],
  ];

  it.each(places)('are kept until %s happens', async (_case, element, userId, open, sent) => {
    show(element, userId);
    await run(open);
    await userEvent.type(notesBox(), 'Blade is blunt');

    // The forms cannot be loaded.
    requirements().mockRejectedValueOnce(new TypeError('offline'));
    await run([button('Confirm')]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(notesBox().value).toBe('Blade is blunt');

    // The forms are cancelled.
    requirements().mockResolvedValueOnce(sdkResult([form]));
    await run([button('Confirm')]);
    await screen.findByRole('button', { name: 'Submit forms' });
    const cancels = screen.getAllByRole('button', { name: 'Cancel' });
    await userEvent.click(cancels[cancels.length - 1]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Submit forms' })).toBeNull());
    expect(notesBox().value).toBe('Blade is blunt');
    expect(sent()).not.toHaveBeenCalled();

    // The server refuses.
    sent().mockRejectedValueOnce(refusal());
    await run([button('Confirm')]);
    await waitFor(() => expect(sent()).toHaveBeenCalledOnce());
    await screen.findByRole('button', { name: 'Confirm' });
    expect(notesBox().value).toBe('Blade is blunt');

    // Cancel keeps them for the same session.
    await run([button('Cancel'), ...open]);
    expect(notesBox().value).toBe('Blade is blunt');

    await run([button('Confirm')]);
    await waitFor(() => expect(sent()).toHaveBeenCalledTimes(2));
    expect(sent().mock.calls[1][0].body).toMatchObject({ notes: 'Blade is blunt' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await run(open);
    expect(notesBox().value).toBe('');
  });

  it('typed for one session of the parallel list do not show up for another', async () => {
    show(parallel, 1);
    await run(parallelEnd);
    await userEvent.type(notesBox(), 'For user2');
    await run([button('Cancel'), button('End session of user3')]);
    expect(notesBox().value).toBe('');
    await run([button('Cancel'), ...parallelEnd]);
    expect(notesBox().value).toBe('For user2');
  });

  it('of one session of the parallel list stay when another one ends', async () => {
    show(parallel, 1);
    await run(parallelEnd);
    await userEvent.type(notesBox(), 'For user2');
    await run([button('Cancel'), button('End session of user3'), button('Confirm')]);
    await waitFor(() => expect(end()).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await run(parallelEnd);
    expect(notesBox().value).toBe('For user2');
  });

  it('stay through a plugin confirmation, are sent with the confirmed start and are then empty', async () => {
    const confirmation = { title: 'Reserved', body: 'Go?', confirmLabel: 'Go on', cancelLabel: 'Not now' };
    const question = () => apiError(409, { code: 'CONFIRMATION_REQUIRED', stepId: 's1', confirmation });
    begin().mockRejectedValueOnce(question()).mockRejectedValueOnce(question());
    show(start, 1);
    await run(startWithNotes);
    await userEvent.type(notesBox(), 'Keep me');
    await run([button('Confirm'), button('Not now')]);
    await waitFor(() => expect(screen.queryByText('Reserved')).toBeNull());
    if (!screen.queryByRole('dialog')) await run(startWithNotes);
    expect(notesBox().value).toBe('Keep me');
    await run([button('Confirm'), button('Go on')]);
    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(3));
    expect(begin().mock.calls[2][0].body).toMatchObject({ notes: 'Keep me', confirmedStepIds: ['s1'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await run(startWithNotes);
    expect(notesBox().value).toBe('');
  });

  it.each<[string, ReactElement, Step[], Partial<Resource>, string, typeof begin | typeof end]>([
    [
      'the duration estimate of a start',
      start,
      startWithNotes,
      { requireSessionDurationEstimate: true },
      'How long will you use this machine?',
      begin,
    ],
    [
      'the maintenance check of an end',
      active,
      endWithNotes,
      { askMaintenanceCheckOnSessionEnd: true },
      'Is the machine OK?',
      end,
    ],
  ])('stay when %s is cancelled', async (_case, element, open, settings, question, sent) => {
    useResource(settings);
    show(element, 1);
    await run(open);
    await userEvent.type(notesBox(), 'Keep me');
    await run([button('Confirm')]);
    await screen.findByText(question);
    const cancels = screen.getAllByRole('button', { name: 'Cancel' });
    await userEvent.click(cancels[cancels.length - 1]);
    await screen.findByRole('button', { name: 'Confirm' });
    expect(notesBox().value).toBe('Keep me');
    expect(sent()).not.toHaveBeenCalled();
  });

  it('stay when a supervised start is closed', async () => {
    useResource({ supervisionMode: SupervisionMode.SUPERVISION_REQUIRED });
    vi.mocked(sdk.resourceIntroducersGetNames).mockResolvedValue(sdkResult([]));
    show(start, 1);
    await run(startWithNotes);
    await userEvent.type(notesBox(), 'Keep me');
    await run([button('Confirm')]);
    await screen.findByText('Supervisor required');
    await waitFor(() => expect(screen.queryByText('Session Notes')).toBeNull());
    await userEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    await waitFor(() => expect(screen.queryByText('Supervisor required')).toBeNull());
    expect(isPending(await screen.findByRole('button', { name: START_NOW }))).toBe(false);
    await run(startWithNotes);
    expect(notesBox().value).toBe('Keep me');
  });

  it.each<[string, ReactElement, Step[]]>([
    ['an own session', active, endWithNotes],
    ['a session of the parallel list', parallel, parallelEnd],
  ])('of %s stay after a device failure and are empty once the retry ended it', async (_case, element, open) => {
    const failure = { code: 'DEVICE_ACTION_FAILED', failureKind: 'transport-dispatch', deviceName: 'Plug' };
    const body = { ...failure, usageId: 40, canForceEnd: true };
    end().mockRejectedValueOnce(apiError(503, body)).mockRejectedValueOnce(apiError(503, body));
    show(element, 1);
    await run(open);
    await userEvent.type(notesBox(), 'Keep me');
    await run([button('Confirm')]);
    await screen.findByRole('dialog', { name: 'Session not ended' });
    await run([button('Close')]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await run(open);
    expect(notesBox().value).toBe('Keep me');
    await run([button('Confirm'), button('Retry')]);
    await waitFor(() => expect(end()).toHaveBeenCalledTimes(3));
    expect(end().mock.calls[2][0].body).toMatchObject({ notes: 'Keep me' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await run(open);
    expect(notesBox().value).toBe('');
  });

  it.each<[string, Step[], string]>([
    ['takeover notes dialog', takeoverWithNotes, 'dialog'],
    ['stop notes dialog', stopWithNotes, 'dialog'],
    ['stop confirmation', [button(STOP)], 'alertdialog'],
  ])("the open %s closes when somebody else's session replaces the shown one", async (_case, open, role) => {
    const client = show(other);
    await run(open);
    await screen.findByRole(role);
    const usage = sessionOf(4, 44, '2026-12-01T11:00:00.000Z');
    vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage, usages: [usage] }));
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.queryByRole(role)).toBeNull());
    expect(screen.getByText('user4')).toBeTruthy();
  });

  it('are not sent with a takeover when somebody else took over while the form was filled in', async () => {
    requirements().mockResolvedValue(sdkResult([form]));
    const client = show(other);
    await run(takeoverWithNotes);
    await userEvent.type(notesBox(), 'For user2');
    await run([button('Confirm')]);
    await screen.findByRole('button', { name: 'Submit forms' });
    const usage = sessionOf(4, 44, '2026-12-01T11:00:00.000Z');
    vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage, usages: [usage] }));
    await act(() => client.invalidateQueries());
    await screen.findByText('user4');
    await waitFor(() => expect(screen.getAllByRole('textbox')).toHaveLength(1));
    await userEvent.type(screen.getByRole('textbox'), 'yes');
    await run([button('Submit forms')]);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Takeover Failed' })),
    );
    expect(begin()).not.toHaveBeenCalled();
    await waitFor(() => expect(isPending(screen.getByRole('button', { name: TAKEOVER }))).toBe(false));
  });

  it.each<[string, Step[]]>([
    ['takeover', takeoverWithNotes],
    ['force-end', stopWithNotes],
  ])("of a %s do not carry over to another person's session", async (_case, open) => {
    const client = show(other);
    await run(open);
    await userEvent.type(notesBox(), 'For user2');
    await run([button('Cancel')]);

    const usage = sessionOf(4, 44, '2026-12-01T11:00:00.000Z');
    vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage, usages: [usage] }));
    await act(() => client.invalidateQueries());
    await screen.findByText('user4');
    await run(open);
    expect(notesBox().value).toBe('');
  });
});

describe('the takeover notes dialog', () => {
  it('says whose session ends', async () => {
    show(other);
    await run(takeoverWithNotes);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Take over resource');
    expect(dialog.textContent).not.toContain('Start Session');
    expect(dialog.textContent).toContain("Confirming ends user2's session right away and starts your own.");
  });

  it('works without a name', async () => {
    show(other, 2, { id: 40, startTime: START } as ResourceUsage);
    await screen.findByText('Unknown User');
    await run(takeoverWithNotes);
    expect((await screen.findByRole('dialog')).textContent).toContain(
      'Confirming ends the current session right away and starts your own.',
    );
  });
});
