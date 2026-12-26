import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, FormFieldType, type ResourceUsage } from '@attraccess/react-query-client';
import * as sdk from '@attraccess/react-query-client/sdk';
import { ActiveSessionDisplay } from './components/ActiveSessionDisplay';
import { OtherUserSessionDisplay } from './components/OtherUserSessionDisplay';
import { ParallelSessionsDisplay } from './components/ParallelSessionsDisplay';
import { StartSessionControls } from './components/StartSessionControls';
import { SwitchProjectDialog } from './components/ActiveSessionDisplay/SwitchProjectDialog';
import { createMockResource } from '../../../test-utils/fixtures';
import { sdkResult } from '../../../test-utils/sdk-mock';

// Every place that needs the forms of a resource, with the real hooks and texts, while the forms cannot be loaded.
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, isAuthenticated: true, hasPermission: () => true }),
}));
vi.mock('../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('./components/ActiveSessionDisplay/flowButtons', () => ({ FlowButtons: () => null }));
vi.mock('./components/ActiveSessionDisplay/SessionProjectSection', () => ({ SessionProjectSection: () => null }));
vi.mock('../../../components/projectsSelect', () => ({
  ProjectsSelect: ({ onChange }: { onChange: (id: number) => void }) => (
    <button onClick={() => onChange(5)}>Pick project 5</button>
  ),
}));

const START = '2026-12-01T10:00:00.000Z';
const sessionOf = (userId: number) =>
  ({ id: 40, userId, startTime: START, user: { id: userId, username: `user${userId}` } }) as ResourceUsage;
const active = <ActiveSessionDisplay resourceId={7} usageId={40} startTime={START} />;
const other = <OtherUserSessionDisplay resourceId={7} />;
const parallel = (
  <ParallelSessionsDisplay resourceId={7} usages={[sessionOf(2)]} activeSessionCount={1} maxParallelSessions={3} />
);
const start = <StartSessionControls resourceId={7} />;

function show(element: ReactElement, userId: number) {
  const usage = sessionOf(userId);
  vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(sdkResult({ usage, usages: [usage] }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

type Step = [role: 'button' | 'menuitem', name: string | RegExp];
async function run(steps: Step[]) {
  for (const [role, name] of steps) await userEvent.click(await screen.findByRole(role, { name }));
}
const button = (name: string): Step => ['button', name];
const item = (name: string): Step => ['menuitem', name];

const requirements = () => vi.mocked(sdk.resourceFormsGetRequirements);
const form = { id: 3, name: 'Cleaning', fields: [{ id: 1, name: 'Clean?', type: FormFieldType.TEXT }] };
const failForms = () => requirements().mockRejectedValue(new TypeError('offline'));
const UNLOADED = 'The forms could not be loaded. Please try again.';
const NOT_ENDED = {
  title: 'Session not ended',
  description: 'The forms could not be loaded, so the session is still running. Please try again.',
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(sdk.getOneResourceById).mockResolvedValue(
    sdkResult(createMockResource({ id: 7, name: 'Saw', allowTakeOver: true })),
  );
  requirements().mockResolvedValue(sdkResult([]));
  vi.mocked(sdk.resourceUsageStartReadiness).mockResolvedValue(sdkResult({ ready: true, reasons: [] }));
  vi.mocked(sdk.resourceUsageStartBlocked).mockResolvedValue(sdkResult({ blocked: false }));
  vi.mocked(sdk.resourceUsageEndSession).mockResolvedValue(sdkResult({ id: 40 }));
  vi.mocked(sdk.resourceUsageStartSession).mockResolvedValue(sdkResult({ id: 41 }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const END: Step[] = [button('End Session')];
const END_WITH_NOTES: Step[] = [button('Alternative Session End'), item('End with Notes'), button('Confirm')];
const PARALLEL_END: Step[] = [button('End session of user2'), button('Confirm')];
const FORCE_END: Step[] = [button("Stop user2's session…"), button('Stop session')];
const FORCE_END_WITH_NOTES: Step[] = [
  button('Alternative stop other user session options'),
  item('Stop other user session with Notes'),
  button('Confirm'),
];
const TAKEOVER: Step[] = [button('Takeover Resource')];
const TAKEOVER_WITH_NOTES: Step[] = [
  button('Alternative takeover options'),
  item('Takeover with Notes'),
  button('Confirm'),
];
const START_NOW: Step[] = [button('Start Using Resource')];
const START_WITH_NOTES: Step[] = [button('Alternative Session Start'), item('Start with Notes'), button('Confirm')];

const end = () => vi.mocked(sdk.resourceUsageEndSession);
const begin = () => vi.mocked(sdk.resourceUsageStartSession);

describe('when the forms cannot be loaded', () => {
  it.each<[string, ReactElement, number, Step[], typeof end, { title: string; description: string }]>([
    ['End Session', active, 1, END, end, NOT_ENDED],
    ['End with notes', active, 1, END_WITH_NOTES, end, NOT_ENDED],
    ['the end from the parallel list', parallel, 2, PARALLEL_END, end, NOT_ENDED],
    ['a force-end', other, 2, FORCE_END, end, NOT_ENDED],
    ['a force-end with notes', other, 2, FORCE_END_WITH_NOTES, end, NOT_ENDED],
    ['a takeover', other, 2, TAKEOVER, begin, { title: 'Session not taken over', description: UNLOADED }],
    [
      'a takeover with notes',
      other,
      2,
      TAKEOVER_WITH_NOTES,
      begin,
      { title: 'Session not taken over', description: UNLOADED },
    ],
    ['a start', start, 1, START_NOW, begin, { title: 'Session not started', description: UNLOADED }],
    ['a start with notes', start, 1, START_WITH_NOTES, begin, { title: 'Session not started', description: UNLOADED }],
  ])('says so after %s, sends nothing and works on the next try', async (_case, element, userId, steps, sent, said) => {
    failForms();
    show(element, userId);
    await run(steps);

    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(said));
    expect(toast.apiError).not.toHaveBeenCalled();
    expect(sent()).not.toHaveBeenCalled();

    requirements().mockResolvedValue(sdkResult([]));
    // The dialog that asked for notes stays open: confirming again is the next try.
    await run(screen.queryByRole('dialog') ? steps.slice(-1) : steps);
    await waitFor(() => expect(sent()).toHaveBeenCalledOnce());
    expect(toast.error).toHaveBeenCalledOnce();
  });

  const formsMissing = () =>
    new ApiError(
      { method: 'POST', url: '' },
      {
        url: '',
        ok: false,
        status: 400,
        statusText: '',
        body: {
          message: 'MissingFormSubmissionException',
          error: 'Form "Laser checklist" must be submitted before proceeding.',
        },
      },
      'Bad Request',
    );

  it('shows one message when the server asks for forms that then cannot be loaded', async () => {
    requirements().mockResolvedValueOnce(sdkResult([]));
    requirements().mockRejectedValue(new TypeError('offline'));
    begin().mockRejectedValueOnce(formsMissing());
    show(start, 1);
    await run(START_NOW);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith({ title: 'Session not started', description: UNLOADED }),
    );
    expect(toast.apiError).not.toHaveBeenCalled();
    expect(begin()).toHaveBeenCalledOnce();

    requirements().mockResolvedValue(sdkResult([]));
    await run(START_NOW);
    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(2));
    expect(toast.error).toHaveBeenCalledOnce();
  });

  it('still reports a retry that the server refuses for its forms again', async () => {
    begin().mockRejectedValue(formsMissing());
    show(start, 1);
    await run(START_NOW);

    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.apiError).toHaveBeenCalledOnce());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('stays silent when the forms are cancelled', async () => {
    requirements().mockResolvedValue(sdkResult([form]));
    show(active, 1);
    await run(END);
    await run([button('Cancel')]);

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Submit forms' })).toBeNull());
    expect(toast.error).not.toHaveBeenCalled();
    expect(end()).not.toHaveBeenCalled();
  });

  it('shows the project change its own message only', async () => {
    failForms();
    show(<SwitchProjectDialog resourceId={7} usage={sessionOf(1)} onClose={() => undefined} />, 1);
    await run([button('Pick project 5')]);
    await userEvent.click(document.querySelector('[data-cy="switch-project-confirm"]') as Element);

    await waitFor(() => expect(toast.apiError).toHaveBeenCalledOnce());
    expect(toast.error).not.toHaveBeenCalled();
    expect(vi.mocked(sdk.resourceUsageSwitchSessionProject)).not.toHaveBeenCalled();
  });
});
