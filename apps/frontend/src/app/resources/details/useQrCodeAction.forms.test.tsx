import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, FormFieldType, SupervisionMode, type Resource } from '@attraccess/react-query-client';
import * as sdk from '@attraccess/react-query-client/sdk';
import { useQrCodeAction } from './useQrCodeAction';
import { LinkStartContext } from '../usage/hooks/LinkStartContext';
import { StartSessionControls } from '../usage/components/StartSessionControls';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { createMockResource } from '../../../test-utils/fixtures';
import { sdkResult } from '../../../test-utils/sdk-mock';

// QR start links, with the real hooks and forms dialog.
vi.mock('@attraccess/react-query-client/sdk', async (importOriginal) =>
  (await import('../../../test-utils/sdk-mock')).spyOnSdk(await importOriginal<object>()),
);
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, isAuthenticated: true, hasPermission: () => true }),
}));
vi.mock('../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('../../../components/projectsSelect', () => ({ ProjectsSelect: () => null }));

function QrLink() {
  return useQrCodeAction({ resourceId: 7 }).confirmationDialog;
}
/** The link and the start button, as the resource page has them. */
function QrPage() {
  const { confirmationDialog, isStarting } = useQrCodeAction({ resourceId: 7 });
  return (
    <LinkStartContext.Provider value={isStarting}>
      <StartSessionControls resourceId={7} />
      {confirmationDialog}
    </LinkStartContext.Provider>
  );
}
function follow(action: string, page = <QrLink />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/resources/7?action=${action}`]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const requirements = () => vi.mocked(sdk.resourceFormsGetRequirements);
const begin = () => vi.mocked(sdk.resourceUsageStartSession);
const useResource = (overrides: Partial<Resource> = {}) =>
  vi
    .mocked(sdk.getOneResourceById)
    .mockResolvedValue(sdkResult(createMockResource({ id: 7, name: 'Saw', allowTakeOver: true, ...overrides })));
const session = (userId: number) => ({ id: 40 + userId, userId, startTime: '2026-12-01T10:00:00.000Z' });
const runningSessions = (userIds: number[], maxParallelSessions = 1) => {
  const usages = userIds.map(session);
  return sdkResult({
    usage: usages[0] ?? null,
    usages,
    activeSessionCount: usages.length,
    maxParallelSessions,
  });
};
const running = (userIds: number[], maxParallelSessions = 1) =>
  vi.mocked(sdk.resourceUsageGetActiveSession).mockResolvedValue(runningSessions(userIds, maxParallelSessions));
const formOf = (name: string) => ({ id: 3, name, fields: [{ id: 1, name: 'Clean?', type: FormFieldType.TEXT }] });
const formsFor = () =>
  requirements().mockImplementation(
    async (options) => sdkResult([formOf(`${options?.query?.action} checklist`)]) as never,
  );
const apiError = (status: number, message: string) =>
  new ApiError({ method: 'POST', url: '' }, { url: '', ok: false, status, statusText: '', body: { message } }, message);
const formsMissing = () => apiError(400, 'MissingFormSubmissionException');
const confirmationRequired = () => {
  const confirmation = { title: 'Reserved', body: 'Go?', confirmLabel: 'Go on' };
  const body = { code: 'CONFIRMATION_REQUIRED', stepId: 's1', confirmation };
  return new ApiError({ method: 'POST', url: '' }, { url: '', ok: false, status: 409, statusText: '', body }, 'x');
};

async function fillForm(kind: string) {
  await screen.findByText(new RegExp(`${kind} checklist`));
  await userEvent.type(screen.getByRole('textbox'), 'yes');
  await userEvent.click(screen.getByRole('button', { name: 'Submit forms' }));
}
const sentBody = (call = 0) => begin().mock.calls[call][0].body;
const answers = [{ formId: 3, answers: [{ fieldId: 1, value: 'yes' }] }];

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  useResource();
  running([]);
  requirements().mockResolvedValue(sdkResult([]));
  vi.mocked(sdk.resourceUsageCanControl).mockResolvedValue(sdkResult({ canControl: true }));
  begin().mockResolvedValue(sdkResult({ id: 41 }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a QR start', () => {
  it.each<[string, string, number[], number, string]>([
    ['start on a free resource', 'start', [], 1, 'start'],
    ['start on a shared resource in use', 'start', [2], 3, 'start'],
    ['startAndTakeover while somebody uses it', 'startAndTakeover', [2], 1, 'takeover'],
    ['startAndTakeover on a free resource', 'startAndTakeover', [], 1, 'start'],
    ['startAndTakeover on a shared resource', 'startAndTakeover', [2], 3, 'start'],
  ])('asks the forms of a %s and sends the answers', async (_case, action, users, max, kind) => {
    useResource({ maxParallelSessions: max });
    running(users, max);
    formsFor();
    follow(action);
    await fillForm(kind);
    await waitFor(() => expect(begin()).toHaveBeenCalledOnce());
    expect(sentBody()).toMatchObject({
      notes: '-- by QR-Code --',
      forceTakeOver: action === 'startAndTakeover',
      formSubmissions: answers,
    });
  });

  it.each<[string, string, () => void]>([
    ['the resource is in use and the link does not take over', 'start', () => running([2])],
    [
      'takeover is not allowed',
      'startAndTakeover',
      () => {
        useResource({ allowTakeOver: false });
        running([2]);
      },
    ],
    [
      'the person may not use the resource',
      'start',
      () => vi.mocked(sdk.resourceUsageCanControl).mockResolvedValue(sdkResult({ canControl: false })),
    ],
    ['a supervisor is required', 'start', () => useResource({ supervisionMode: SupervisionMode.SUPERVISION_REQUIRED })],
    [
      'every place is taken',
      'start',
      () => {
        useResource({ maxParallelSessions: 2 });
        running([2, 3], 2);
      },
    ],
  ])('asks no form when %s', async (_case, action, arrange) => {
    formsFor();
    arrange();
    begin().mockRejectedValue(apiError(400, 'ResourceInUseError'));
    follow(action);
    await waitFor(() => expect(toast.apiError).toHaveBeenCalledOnce());
    expect(requirements()).not.toHaveBeenCalled();
    expect(begin()).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Submit forms' })).toBeNull();
  });

  it('asks the other forms and starts once more when the state changed meanwhile', async () => {
    formsFor();
    begin().mockImplementationOnce(async () => {
      running([2]);
      throw formsMissing();
    });
    follow('startAndTakeover');
    await fillForm('start');
    await fillForm('takeover');
    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(2));
    expect(sentBody(1)).toMatchObject({ forceTakeOver: true, formSubmissions: answers });
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(toast.apiError).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('reports a second refusal for the forms once', async () => {
    formsFor();
    begin().mockRejectedValue(formsMissing());
    follow('start');
    await fillForm('start');
    await fillForm('start');
    await waitFor(() => expect(toast.apiError).toHaveBeenCalledOnce());
    expect(begin()).toHaveBeenCalledTimes(2);
  });

  it('runs alone: a press on Start while the link loads does nothing', async () => {
    vi.mocked(sdk.resourceUsageStartReadiness).mockResolvedValue(sdkResult({ ready: true, reasons: [] }));
    vi.mocked(sdk.resourceUsageStartBlocked).mockResolvedValue(sdkResult({ blocked: false }));
    let answer!: () => void;
    requirements().mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(sdkResult([formOf('start checklist')]) as never);
        }) as never,
    );
    follow('start', <QrPage />);
    const button = await screen.findByRole('button', { name: 'Start Using Resource' });
    await waitFor(() => expect(button).toHaveAttribute('data-pending', 'true'));
    await userEvent.click(button);
    await waitFor(() => expect(requirements()).toHaveBeenCalled());
    await act(async () => answer());
    await fillForm('start');

    await waitFor(() => expect(begin()).toHaveBeenCalledOnce());
    expect(requirements()).toHaveBeenCalledOnce();
    await waitFor(() => expect(button).not.toHaveAttribute('data-pending'));
  });

  it('keeps the start button waiting for the start after a plugin confirmation', async () => {
    vi.mocked(sdk.resourceUsageStartReadiness).mockResolvedValue(sdkResult({ ready: true, reasons: [] }));
    vi.mocked(sdk.resourceUsageStartBlocked).mockResolvedValue(sdkResult({ blocked: false }));
    let answer!: () => void;
    begin()
      .mockRejectedValueOnce(confirmationRequired())
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => resolve(sdkResult({ id: 41 }) as never);
          }) as never,
      );
    follow('start', <QrPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Go on' }));
    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(2));
    const button = screen.getByRole('button', { name: 'Start Using Resource', hidden: true });
    await waitFor(() => expect(button).toHaveAttribute('data-pending', 'true'));
    await act(async () => answer());
    await waitFor(() => expect(button).not.toHaveAttribute('data-pending'));
  });

  it('asks the estimate, then the forms, and sends both again after a plugin confirmation', async () => {
    useResource({ requireSessionDurationEstimate: true });
    formsFor();
    begin().mockRejectedValueOnce(confirmationRequired());
    follow('start');
    await screen.findByText('How long will you use this machine?');
    expect(requirements()).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '4h 0m' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    await fillForm('start');
    await userEvent.click(await screen.findByRole('button', { name: 'Go on' }));
    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(2));
    expect(sentBody()).toMatchObject({ estimatedDurationMinutes: 240, formSubmissions: answers });
    expect(sentBody(1)).toEqual({ ...sentBody(), confirmedStepIds: ['s1'] });
  });

  it('sends nothing when the form is cancelled', async () => {
    formsFor();
    follow('start');
    await screen.findByText(/start checklist/);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Submit forms' })).toBeNull());
    expect(begin()).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.apiError).not.toHaveBeenCalled();
  });

  const UNLOADED = 'The forms could not be loaded. Please try again.';
  it.each<[string, string, () => void, string]>([
    ['the forms', 'start', () => requirements().mockRejectedValue(new TypeError('offline')), 'Session not started'],
    [
      'the takeover forms',
      'startAndTakeover',
      () => {
        running([2]);
        requirements().mockRejectedValue(new TypeError('offline'));
      },
      'Session not taken over',
    ],
    [
      'the session state',
      'startAndTakeover',
      () => vi.mocked(sdk.resourceUsageGetActiveSession).mockRejectedValue(new TypeError('offline')),
      'Session not started',
    ],
  ])('says so once and sends nothing when %s cannot be loaded', async (_case, action, arrange, title) => {
    arrange();
    follow(action);
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith({ title, description: UNLOADED }));
    expect(begin()).not.toHaveBeenCalled();
    expect(toast.apiError).not.toHaveBeenCalled();
  });

  it('asks the start forms of somebody who may not see the running sessions', async () => {
    formsFor();
    vi.mocked(sdk.resourceUsageGetActiveSession).mockRejectedValue(apiError(403, 'Forbidden'));
    follow('start');
    await fillForm('start');
    await waitFor(() => expect(begin()).toHaveBeenCalledOnce());
  });

  it('asks them the takeover forms when the server refused a takeover with the start forms', async () => {
    formsFor();
    vi.mocked(sdk.resourceUsageGetActiveSession).mockRejectedValue(apiError(403, 'Forbidden'));
    begin().mockRejectedValueOnce(formsMissing());
    follow('startAndTakeover');
    await fillForm('start');
    await fillForm('takeover');
    await waitFor(() => expect(begin()).toHaveBeenCalledTimes(2));
  });

  it('is sent without the session state when it is refused whatever that is', async () => {
    vi.mocked(sdk.resourceUsageCanControl).mockResolvedValue(sdkResult({ canControl: false }));
    vi.mocked(sdk.resourceUsageGetActiveSession).mockRejectedValue(new TypeError('offline'));
    follow('start');
    await waitFor(() => expect(begin()).toHaveBeenCalledOnce());
    expect(toast.error).not.toHaveBeenCalled();
  });
});

it.each([
  ['English', API_ERROR_TRANSLATIONS_EN],
  ['German', API_ERROR_TRANSLATIONS_DE],
])('has a readable %s text for the refusal for missing forms', (_language, texts) => {
  const text = (texts as Record<string, { title: string; description: string }>).MissingFormSubmissionException;
  expect(text?.title).toBeTruthy();
  expect(text?.description).not.toContain('MissingFormSubmissionException');
});
