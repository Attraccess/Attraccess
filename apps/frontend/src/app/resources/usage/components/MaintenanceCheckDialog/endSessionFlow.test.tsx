import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResourceUsage } from '@attraccess/react-query-client';
import { ActiveSessionDisplay } from '../ActiveSessionDisplay';
import { ParallelSessionsDisplay } from '../ParallelSessionsDisplay';
import { useMaintenanceCheck } from '../../hooks/useMaintenanceCheck';

// The "Is the machine OK?" check in the end flows of the resource page, with the real hook and dialog.
const state = vi.hoisted(() => ({
  modules: ['maintenance'] as string[],
  valid: true,
  licenseFailed: false,
  canManage: false,
  /** The permissions query has not answered yet. */
  permissionsPending: false,
  /** The permissions query failed. */
  permissionsFailed: false,
  setting: true,
  forms: vi.fn(),
  end: vi.fn(),
  toast: { success: vi.fn(), warning: vi.fn(), apiError: vi.fn(), error: vi.fn() },
  endOptions: [] as { onSuccess?: (data: unknown, variables?: unknown) => void }[],
  invalidate: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () =>
    state.licenseFailed
      ? { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' }
      : { data: { valid: state.valid, modules: state.modules } },
  useCanManageMaintenance: () => {
    if (state.permissionsFailed) return { data: undefined, isPending: false, isError: true };
    if (state.permissionsPending) return { data: undefined, isPending: true };
    return { data: { canManage: state.canManage }, isPending: false };
  },
  useGetOneResourceById: () => ({ data: { id: 5, askMaintenanceCheckOnSessionEnd: state.setting } }),
  useListMaintenanceRequestsKey: 'maintenance-requests',
  useResourceUsageEndSession: (_key: unknown, options: (typeof state.endOptions)[number]) => {
    const variables = { path: { resourceId: 5 }, body: {} };
    state.endOptions.push({ onSuccess: (data) => options.onSuccess?.(data, variables) });
    return { mutateAsync: async (sent: unknown) => state.end(sent), isPending: false };
  },
  useResourceUsageGetActiveSession: () => ({ data: { usages: [{ id: 22, userId: 1 }] } }),
  useResourceIntroducersGetNames: () => ({ data: [] }),
  useMessagingContactResourceHolder: () => ({ mutate: vi.fn(), isPending: false }),
  UseResourceUsageGetActiveSessionKeyFn: () => [],
  UseResourceUsageGetHistoryKeyFn: () => [],
  useGetNetworkRestrictionStatusKey: 'network-status',
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, resetQueries: vi.fn() }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  AttraccessUser: () => null,
  DateTimeDisplay: () => null,
  useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 }, isAuthenticated: true, hasPermission: () => true }),
}));
vi.mock('../../../../../hooks/useNetworkRestriction', () => ({
  useNetworkRestriction: () => ({ isRestricted: () => false }),
}));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => state.toast }));
vi.mock('../../../forms/hooks/useResourceFormsSubmission', () => ({
  useResourceFormsSubmission: () => ({
    requestForms: state.forms,
    requestEndForms: () =>
      state.forms('end').then(
        (formSubmissions: unknown) => ({ formSubmissions }),
        () => null,
      ),
    modal: null,
    clearFormsDraft: vi.fn(),
  }),
}));
vi.mock('../SessionStatusCard', () => ({
  SessionStatusCard: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('../SessionTimer', () => ({ SessionTimer: () => null }));
vi.mock('../SessionNotesModal', () => ({
  SessionModalMode: { END: 'end' },
  SessionNotesModal: ({ isOpen, onConfirm }: { isOpen: boolean; onConfirm: (notes: string) => void }) =>
    isOpen ? <button onClick={() => onConfirm('some notes')}>Confirm notes</button> : null,
}));
vi.mock('../ActiveSessionDisplay/flowButtons', () => ({ FlowButtons: () => null }));
// Changing the project has its own tests next to the component.
vi.mock('../ActiveSessionDisplay/SessionProjectSection', () => ({ SessionProjectSection: () => null }));
vi.mock('../../../../plugins/PluginSlot', () => ({ PluginSlot: () => null }));

const renderActive = () =>
  render(<ActiveSessionDisplay resourceId={5} usageId={22} startTime="2026-08-27T10:00:00.000Z" />);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const question = () => screen.queryByRole('heading', { name: 'title' });
const endBody = () => state.end.mock.calls[0][0].body;

describe('"Is the machine OK?" before ending your own session', () => {
  beforeEach(() => {
    state.modules = ['maintenance'];
    state.valid = true;
    state.licenseFailed = false;
    state.canManage = false;
    state.permissionsPending = false;
    state.permissionsFailed = false;
    state.setting = true;
    state.endOptions = [];
    state.forms = vi.fn().mockResolvedValue([]);
    state.end = vi.fn();
    state.invalidate.mockReset();
    Object.values(state.toast).forEach((toast) => toast.mockReset());
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('asks before any form and ends without a request when the machine is OK', async () => {
    renderActive();
    press('endSession');

    expect(await screen.findByRole('heading', { name: 'title' })).toBeInTheDocument();
    expect(state.forms).not.toHaveBeenCalled();
    press('machineOk');

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(state.forms).toHaveBeenCalledWith('end');
    expect(endBody()).toEqual({ usageId: 22, formSubmissions: [] });
    expect(question()).toBeNull();
  });

  it('requires a reason of three characters and sends it trimmed with the end call', async () => {
    renderActive();
    press('endSession');
    await screen.findByRole('heading', { name: 'title' });
    press('needsMaintenance');

    const reason = screen.getByRole('textbox', { name: /reasonLabel/ });
    fireEvent.change(reason, { target: { value: '  ab  ' } });
    expect(screen.getByRole('button', { name: 'continue' })).toBeDisabled();
    expect(state.forms).not.toHaveBeenCalled();
    fireEvent.change(reason, { target: { value: '  Blade is dull ' } });
    press('continue');

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(endBody()).toEqual({ usageId: 22, formSubmissions: [], maintenanceRequest: { reason: 'Blade is dull' } });
  });

  const START = '2026-08-27T10:00:00.000Z';
  it.each([
    // A split made elsewhere continues the same session, which started at the same time, in a new record.
    ['the continuation of a session that was split while it asked', 31, START, 31],
    // A new session is not the one the person asked to end: the old id is sent, which the API refuses.
    ['never a new session that started while it asked', 31, '2026-08-27T11:00:00.000Z', 22],
  ])('ends %s', async (_case, usageId, startTime, endedUsageId) => {
    const view = renderActive();
    press('endSession');
    await screen.findByRole('heading', { name: 'title' });

    view.rerender(<ActiveSessionDisplay resourceId={5} usageId={usageId} startTime={startTime} />);
    press('needsMaintenance');
    fireEvent.change(screen.getByRole('textbox', { name: /reasonLabel/ }), { target: { value: 'Blade is dull' } });
    press('continue');

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(endBody()).toEqual({
      usageId: endedUsageId,
      formSubmissions: [],
      maintenanceRequest: { reason: 'Blade is dull' },
    });
  });

  it('comes after the notes of "End with notes"', async () => {
    renderActive();
    // The icon-only trigger next to "End session" (the only collapsed menu button) opens "End with notes".
    await userEvent.click(screen.getByRole('button', { expanded: false }));
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'alternativeEndSessionOptionsMenu.endWithNotes.label' }),
    );
    press('Confirm notes');
    await screen.findByRole('heading', { name: 'title' });
    press('machineOk');

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(endBody()).toEqual({ usageId: 22, notes: 'some notes', formSubmissions: [] });
  });

  it('keeps the session running when the check is cancelled, also after choosing maintenance', async () => {
    renderActive();
    press('endSession');
    await screen.findByRole('heading', { name: 'title' });
    press('needsMaintenance');
    press('cancel');

    await waitFor(() => expect(question()).toBeNull());
    expect(state.forms).not.toHaveBeenCalled();
    expect(state.end).not.toHaveBeenCalled();
  });

  it('sends nothing when the end forms are cancelled after answering', async () => {
    state.forms = vi.fn().mockRejectedValue(new Error('user_cancelled_forms'));
    renderActive();
    press('endSession');
    await screen.findByRole('heading', { name: 'title' });
    press('machineOk');

    await waitFor(() => expect(state.forms).toHaveBeenCalled());
    expect(state.end).not.toHaveBeenCalled();
  });

  it.each([
    ['without the maintenance license', () => (state.modules = [])],
    ['with an invalid license that lists maintenance', () => (state.valid = false)],
    ['when the license failed to load', () => (state.licenseFailed = true)],
    ['for somebody who manages maintenance', () => (state.canManage = true)],
    ['when the resource does not ask', () => (state.setting = false)],
  ])('is skipped %s', async (_name, arrange) => {
    arrange();
    renderActive();
    press('endSession');

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(question()).toBeNull();
    expect(endBody()).toEqual({ usageId: 22, formSubmissions: [] });
  });

  it('waits for data that is still loading and then asks', async () => {
    state.permissionsPending = true;
    const view = renderActive();
    press('endSession');

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(question()).toBeNull();
    expect(state.end).not.toHaveBeenCalled();

    state.permissionsPending = false;
    view.rerender(<ActiveSessionDisplay resourceId={5} usageId={22} startTime={START} />);

    expect(await screen.findByRole('heading', { name: 'title' })).toBeInTheDocument();
    expect(state.end).not.toHaveBeenCalled();
    press('machineOk');
    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(endBody()).toEqual({ usageId: 22, formSubmissions: [] });
  });

  it('ends without asking once the wait is over and the data never came', async () => {
    vi.useFakeTimers();
    state.permissionsPending = true;
    renderActive();
    press('endSession');

    await act(() => vi.advanceTimersByTimeAsync(2_900));
    expect(state.end).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(200));

    expect(state.end).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
    expect(endBody()).toEqual({ usageId: 22, formSubmissions: [] });
  });

  it('shows End as busy while it waits, so pressing it again does not end the session twice', async () => {
    vi.useFakeTimers();
    state.permissionsPending = true;
    renderActive();
    press('endSession');

    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole('button', { name: 'endSession' })).toHaveAttribute('data-pending', 'true');
    press('endSession');
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    expect(state.end).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'endSession' })).not.toHaveAttribute('data-pending');
  });

  it('stops waiting when the page goes away, so ending never hangs', async () => {
    vi.useFakeTimers();
    state.permissionsPending = true;
    const { result, unmount } = renderHook(() => useMaintenanceCheck(5));
    const answer = result.current.requestMaintenanceCheck(1);
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    await expect(answer).resolves.toEqual({});
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends at once without asking when the permissions could not be loaded', async () => {
    state.permissionsFailed = true;
    renderActive();
    press('endSession');

    // Well below the wait: a failed load is an answer, not something to wait for.
    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1), { timeout: 500 });
    expect(question()).toBeNull();
    expect(endBody()).toEqual({ usageId: 22, formSubmissions: [] });
  });

  it('confirms a filed request after the session ended, and warns when it was not filed', () => {
    renderActive();
    const ended = state.endOptions.at(-1);

    ended?.onSuccess?.({ maintenanceRequestFiled: true });
    expect(state.toast.success).toHaveBeenCalledWith({ title: 'filed.title', description: 'filed.description' });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['maintenance-requests'] });
    expect(state.toast.warning).not.toHaveBeenCalled();

    state.toast.success.mockReset();
    ended?.onSuccess?.({ maintenanceRequestFiled: false });
    expect(state.toast.warning).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'notFiled.title', description: 'notFiled.description' }),
    );
    expect(state.toast.success).toHaveBeenCalledTimes(1); // only "session ended"

    state.toast.success.mockReset();
    state.toast.warning.mockReset();
    ended?.onSuccess?.({});
    expect(state.toast.success).toHaveBeenCalledTimes(1);
    expect(state.toast.warning).not.toHaveBeenCalled();
  });

  const mountParallel = (userId: number) => {
    const usage = { id: 31, userId, startTime: '2026-09-01T12:00:00Z', user: { id: userId, username: 'x' } };
    render(
      <MemoryRouter>
        <ParallelSessionsDisplay
          resourceId={5}
          usages={[usage as unknown as ResourceUsage]}
          activeSessionCount={1}
          maxParallelSessions={3}
        />
      </MemoryRouter>,
    );
  };
  const renderParallel = (userId: number) => {
    mountParallel(userId);
    press('endSession.ariaLabel');
    press('Confirm notes');
  };

  it('confirms a filed request after ending in the parallel session list, and warns when it was not filed', () => {
    mountParallel(1);
    const ended = state.endOptions.at(-1);

    ended?.onSuccess?.({ maintenanceRequestFiled: false });
    expect(state.toast.warning).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'notFiled.title', description: 'notFiled.description' }),
    );
    expect(state.toast.success).toHaveBeenCalledTimes(1); // only "session ended"
    expect(state.toast.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'endSession.successful' }));
    expect(state.invalidate).not.toHaveBeenCalledWith({ queryKey: ['maintenance-requests'] });

    state.toast.success.mockReset();
    state.toast.warning.mockReset();
    ended?.onSuccess?.({ maintenanceRequestFiled: true });
    expect(state.toast.success).toHaveBeenCalledWith({ title: 'filed.title', description: 'filed.description' });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['maintenance-requests'] });
    expect(state.toast.warning).not.toHaveBeenCalled();
  });

  it('asks in the parallel session list when the session is your own', async () => {
    renderParallel(1);
    await screen.findByRole('heading', { name: 'title' });
    press('needsMaintenance');
    fireEvent.change(screen.getByRole('textbox', { name: /reasonLabel/ }), { target: { value: 'Smoke' } });
    press('continue');

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(endBody()).toEqual({
      usageId: 31,
      notes: 'some notes',
      formSubmissions: [],
      maintenanceRequest: { reason: 'Smoke' },
    });
  });

  it("never asks when ending somebody else's session", async () => {
    renderParallel(2);

    await waitFor(() => expect(state.end).toHaveBeenCalledTimes(1));
    expect(question()).toBeNull();
    expect(endBody()).toEqual({ usageId: 31, notes: 'some notes', formSubmissions: [] });
  });
});
