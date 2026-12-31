// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, UseAuditControllerMetaKeyFn } from '@attraccess/react-query-client';
import type { AuditEntryDto, AuditMetaDto, AuditSettingsDto } from '@attraccess/react-query-client';
import { AuditLogSection } from './index';
import { auditLabel } from './components/auditLabel';
import { auditValue } from './components/auditValue';
import { humanize } from './audit-log-model';
import de from './de.json';
import en from './en.json';

// Allow query notifications to settle when the shared CI/dev host is busy.
configure({ asyncUtilTimeout: 10000 });

const { list, getMeta, getSettings, updateSettings, permissions } = vi.hoisted(() => ({
  list: vi.fn(),
  getMeta: vi.fn(),
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  permissions: new Set<string>(),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@attraccess/react-query-client')>();
  // Route the generated hooks through the real react-query primitives into the test
  // doubles, so caching, retries and key-driven refetches behave as in production.
  // `list` receives the query parameters of the list request.
  const { useMutation, useQuery } = await import('@tanstack/react-query');
  return {
    ...original,
    auditControllerList: async ({ query }: { query?: object }) => ({ data: await list(query ?? {}) }),
    useAuditControllerList: (params?: { query?: object }, _queryKey?: unknown, options?: object) =>
      useQuery({
        queryKey: original.UseAuditControllerListKeyFn(params as never),
        queryFn: () => list(params?.query ?? {}),
        ...options,
      }),
    useAuditControllerMeta: (_clientOptions: unknown, _queryKey?: unknown, options?: object) =>
      useQuery({
        queryKey: original.UseAuditControllerMetaKeyFn(),
        queryFn: () => getMeta(),
        ...options,
      }),
    useSettingsControllerGetAuditSettings: (_clientOptions: unknown, _queryKey?: unknown, options?: object) =>
      useQuery({
        queryKey: original.UseSettingsControllerGetAuditSettingsKeyFn(),
        queryFn: () => getSettings(),
        ...options,
      }),
    useSettingsControllerUpdateAuditSettings: (_mutationKey: unknown, options?: object) =>
      useMutation({
        mutationFn: (variables: { body: unknown }) => updateSettings(variables),
        ...options,
      }),
  };
});
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => permissions.has(permission) }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => {
  const { get } = await import('lodash-es');
  return {
    ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
    useTranslations: ({ en }: { en: Record<string, unknown> }) => ({
      language: 'en',
      t: (key: string) => get(en, key, key),
    }),
  };
});

const entry: AuditEntryDto = {
  id: 52,
  at: '2026-09-13T12:00:37.000Z',
  domain: 'resource',
  pluginId: 'core',
  action: 'maintenance_schedule.updated',
  operationId: 'audit-operation',
  actorId: 7,
  actorUsername: 'Workshop admin',
  authenticationMethod: 'session',
  apiTokenId: null,
  outcome: 'succeeded',
  subjectType: 'resource',
  subjectId: 2,
  subjectLabel: 'Laser cutter',
  details: {
    before: JSON.stringify({ enabled: false, interval: 7 }),
    after: JSON.stringify({ enabled: true, interval: 7 }),
    scheduleId: 5,
  },
};
const settings: AuditSettingsDto = {
  enabled: true,
  domains: ['billing', 'resource'],
  plugin_domains_disabled: [],
  retention_days: 90,
  pin_photos_allowed: true,
  pin_photos_notice: true,
};
// Plugin domains come from the API meta endpoint; the UI never hardcodes one.
const meta: AuditMetaDto = {
  domains: [
    { id: 'billing', source: 'core' },
    { id: 'resource', source: 'core' },
    { id: 'demo', source: 'plugin', labels: { en: 'Demo devices', de: 'Demo-Geräte' } },
  ],
  subjectTypes: ['resource', 'billing.transaction', 'demo.device'],
  actions: ['resource.updated', 'demo.publication'],
};
let client: QueryClient;
function mount(queries: { retry: number | false; retryDelay?: number } = { retry: false }) {
  client = new QueryClient({ defaultOptions: { queries: { ...queries, gcTime: 0 }, mutations: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuditLogSection />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
/** Like `mount`, with a data router whose history the test can walk, as the browser's Back button does. */
function mountWithDataRouter() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <QueryClientProvider client={client}>
            <AuditLogSection />
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
async function inspect(id: number) {
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^Actions for .+ \\(#${id}\\)$`) }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'View event' }));
}
beforeEach(() => {
  // jsdom lacks the layout observers and animation API used by HeroUI's tabs.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        /* No layout in jsdom. */
      }
      unobserve() {
        /* No layout in jsdom. */
      }
      disconnect() {
        /* No layout in jsdom. */
      }
    },
  );
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
  vi.clearAllMocks();
  permissions.clear();
  permissions.add('system.audit.read');
  permissions.add('system.settings.manage');
  list.mockResolvedValue({ items: [entry], nextCursor: 51 });
  getMeta.mockResolvedValue(meta);
  getSettings.mockResolvedValue(settings);
  updateSettings.mockImplementation(async ({ body }) => body);
});
afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

describe('audit admin workflows', () => {
  it('keeps the load error while a retry runs, but not for another sort', async () => {
    let fail: () => void = () => undefined;
    list.mockImplementation(() => new Promise((_resolve, reject) => (fail = () => reject(new Error('offline')))));
    mount();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    fail();
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
    expect(screen.getByText(en.loadError)).toBeInTheDocument();
    expect(screen.queryByText(/events on this page/)).toBeNull();
    fail();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).not.toHaveAttribute('data-pending'));
    expect(screen.getByText(en.loadError)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('columnheader', { name: /Time/ }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(en.loadError)).toBeNull();
  });

  it('does not call an empty log empty after a failed refresh', async () => {
    list.mockResolvedValue({ items: [], nextCursor: null });
    mount();
    await screen.findByText(/events on this page/);
    list.mockRejectedValue(new Error('offline'));
    await act(() => client.refetchQueries());
    expect(await screen.findByText(en.loadError)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText(/events on this page/)).toBeNull();
  });

  it.each(['From', 'To'])(
    'blocks applying an incomplete %s date until completed or cleared',
    async (label) => {
      const user = userEvent.setup();
      mount();
      await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
      const field = within(screen.getAllByRole('group', { name: label })[0]);
      const apply = screen.getByRole('button', { name: 'Apply filters' });
      for (const [segment, value] of [
        ['month', '11'],
        ['day', '23'],
        ['year', '2026'],
        ['hour', '05'],
        ['minute', '45'],
        ['AM/PM', 'a'],
      ]) {
        await user.click(field.getByRole('spinbutton', { name: new RegExp(`^${segment},`) }));
        await user.keyboard(value);
      }
      expect(apply).toBeEnabled();
      await user.click(field.getByRole('spinbutton', { name: /^day,/ }));
      await user.keyboard('{Backspace}{Backspace}');
      expect(apply).toBeDisabled();
      expect(screen.getByText('Enter valid dates.')).toBeInTheDocument();
      const requestsBefore = list.mock.calls.length;
      await user.click(apply);
      // Guard the submit handler too, including submissions that bypass the button.
      const filterForm = apply.closest('form');
      if (!filterForm) throw new Error('Missing filter form');
      fireEvent.submit(filterForm);
      expect(list).toHaveBeenCalledTimes(requestsBefore);
      await user.click(field.getByRole('spinbutton', { name: /^day,/ }));
      await user.keyboard('24');
      expect(apply).toBeEnabled();
      await user.click(apply);
      const key = label.toLowerCase();
      await waitFor(() =>
        expect(list).toHaveBeenLastCalledWith(
          expect.objectContaining({
            [key]: new Date('2026-11-24T05:45').toISOString(),
          }),
        ),
      );
      await user.click(field.getByRole('spinbutton', { name: /^day,/ }));
      await user.keyboard('{Backspace}{Backspace}');
      await user.click(field.getByRole('button', { name: `Clear date: ${label}` }));
      expect(apply).toBeEnabled();
      await user.click(apply);
      await waitFor(() => expect(list.mock.lastCall?.[0]).not.toHaveProperty(key));
    },
    60000,
  );
  it('shows localized settings and preserves API-token and request provenance in the details', async () => {
    list.mockResolvedValue({
      items: [
        {
          ...entry,
          domain: 'administration',
          action: 'settings.updated',
          subjectType: 'setting',
          subjectId: 123456,
          authenticationMethod: 'api-token',
          apiTokenId: 19,
          ipAddress: '192.0.2.7',
          userAgent: 'Audit verification client',
          details: { settingKey: 'audit.enabled', before: 'true', after: 'false' },
        },
      ],
      nextCursor: null,
    });
    mount();
    await inspect(52);
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        new Intl.DateTimeFormat('en', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }).format(new Date(entry.at)),
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Audit logging')).toBeInTheDocument();
    expect(within(dialog).getByText('settings.updated')).toBeInTheDocument();
    expect(within(dialog).getByText('setting #123456')).toBeInTheDocument();
    expect(within(dialog).getByText('api-token')).toBeInTheDocument();
    expect(within(dialog).getByText('#19')).toBeInTheDocument();
    expect(within(dialog).getByText('192.0.2.7')).toBeInTheDocument();
    expect(within(dialog).getByText('Audit verification client')).toBeInTheDocument();
    expect(within(dialog).getByText('audit.enabled')).toBeInTheDocument();
  });

  it('opens an event from a click anywhere in its table row', async () => {
    list.mockResolvedValue({ items: [entry], nextCursor: null });
    mount();
    const grid = await screen.findByRole('grid');
    const actor = await within(grid).findByText('Workshop admin');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(actor);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('maintenance_schedule.updated')).toBeInTheDocument();
  });

  it('explains missing snapshots and preserves changed-field metadata', async () => {
    list.mockResolvedValue({
      items: [{ ...entry, details: { changedFields: '["password"]' } }],
      nextCursor: null,
    });
    mount();
    await inspect(52);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Password')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Not recorded')).toHaveLength(2);
    const changedFields = within(dialog).getByText(/\[\s*"password"\s*\]/);
    expect(JSON.parse(changedFields.textContent ?? '')).toEqual(['password']);
  });

  it('keeps malformed change metadata visible and identifies current names in the event details', async () => {
    list.mockResolvedValue({
      items: [
        {
          ...entry,
          actorUsernameSource: 'current',
          subjectLabelSource: 'current',
          details: { changedFields: '["truncated' },
        },
      ],
      nextCursor: null,
    });
    mount();
    await inspect(52);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('["truncated')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Current name; may have changed since this event')).toHaveLength(2);
    expect(within(dialog).getByText('#7')).toBeInTheDocument();
    expect(within(dialog).getByText('resource #2')).toBeInTheDocument();
  });

  it('opens a readable change comparison and exposes only changed fields', async () => {
    mount();
    await inspect(52);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('What changed')).toBeInTheDocument();
    expect(within(dialog).getByText('Enabled')).toBeInTheDocument();
    expect(within(dialog).getByText('false')).toBeInTheDocument();
    expect(within(dialog).getByText('true')).toBeInTheDocument();
    expect(within(dialog).queryByText('Interval')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Workshop admin')).toBeInTheDocument();
  });

  it('shows a meter allocation change with its labels and allocation names', async () => {
    list.mockResolvedValue({
      items: [
        {
          ...entry,
          action: 'meter.updated',
          details: {
            meterId: 4,
            meterName: 'Energy',
            'before.allocation': 'shared',
            'after.allocation': 'per-session',
          },
        },
      ],
      nextCursor: null,
    });
    mount();
    await inspect(52);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Meter updated')).toBeInTheDocument();
    expect(within(dialog).getByText('Allocation')).toBeInTheDocument();
    expect(within(dialog).getByText('Meter name')).toBeInTheDocument();
    expect(within(dialog).getByText('Allocation before')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Shared and split')).toHaveLength(2);
    expect(within(dialog).getAllByText('Measured per session')).toHaveLength(2);
    expect(within(dialog).queryByText('per-session')).not.toBeInTheDocument();
  });

  it('returns from the older page without sending the invalid zero cursor', async () => {
    list.mockImplementation(async ({ beforeId }) => ({
      items: [{ ...entry, id: beforeId ? 50 : 52 }],
      nextCursor: beforeId ? null : 51,
    }));
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    await userEvent.click(screen.getByRole('button', { name: 'Older' }));
    await screen.findByRole('button', { name: /^Actions for .+ \(#50\)$/ });
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }));
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    expect(list.mock.calls.some(([query]) => query.beforeId === 51)).toBe(true);
    expect(list.mock.calls.some(([query]) => query.beforeId === 0)).toBe(false);
  });

  it('labels the pages by time when the log runs oldest first', async () => {
    list.mockImplementation(async ({ beforeId }) => ({
      items: [{ ...entry, id: beforeId ? 52 : 50 }],
      nextCursor: beforeId ? null : 51,
    }));
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#50\)$/ });
    await userEvent.click(screen.getByRole('columnheader', { name: /Time/ }));

    // Oldest first, the next page holds newer events and the way back leads to older ones.
    expect(screen.getByRole('button', { name: 'Older' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }));
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    expect(screen.getByRole('button', { name: 'Older' })).toBeEnabled();
  });

  it('starts on the first page when Back restores the previous sort', async () => {
    list.mockImplementation(async ({ beforeId }) => ({
      items: [{ ...entry, id: beforeId ? 50 : 52 }],
      nextCursor: beforeId ? null : 51,
    }));
    const router = mountWithDataRouter();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    await userEvent.click(screen.getByRole('columnheader', { name: /Time/ }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ sortDirection: 'asc' })));
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    // Oldest first, the next page holds newer events.
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }));
    await screen.findByRole('button', { name: /^Actions for .+ \(#50\)$/ });
    expect(screen.getByText(/^Page 2/)).toBeInTheDocument();

    await act(() => router.navigate(-1));

    // The cursor of the oldest-first order means nothing newest first.
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    expect(screen.getByText(/^Page 1/)).toBeInTheDocument();
    expect(list.mock.lastCall?.[0].beforeId).toBeUndefined();
    expect(list.mock.lastCall?.[0].sortDirection).not.toBe('asc');
  });

  it('validates IDs before applying filters and preserves the current result on invalid input', async () => {
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    await userEvent.click(screen.getByRole('button', { name: 'More filters' }));
    await userEvent.type(screen.getByLabelText('Actor ID'), '-1');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Actor and target IDs must be positive whole numbers.')).toBeInTheDocument();
    expect(list.mock.calls.some(([query]) => query.actorId === -1)).toBe(false);
    await userEvent.clear(screen.getByLabelText('Actor ID'));
    await userEvent.type(screen.getByLabelText('Actor ID'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: 7, beforeId: undefined })),
    );
  });

  it('keeps the expanded filters after switching to the settings tab and back', async () => {
    // The Activity panel unmounts on a tab switch, so the disclosure state has to live above the tabs.
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    await userEvent.click(screen.getByRole('button', { name: 'More filters' }));
    expect(screen.getByLabelText('Actor ID')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Logging settings' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Activity' }));
    expect(await screen.findByLabelText('Actor ID')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fewer filters' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('clears partially typed dates when resetting all filters', async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    fireEvent.change(screen.getByLabelText('Event prefix'), { target: { value: 'resource.' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ eventPrefix: 'resource.' })));
    const from = within(screen.getAllByRole('group', { name: 'From' })[0]);
    await user.click(from.getByRole('spinbutton', { name: /^month,/ }));
    await user.keyboard('11');
    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /Clear filters/ }));
    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeEnabled();
    expect(screen.queryByText('Enter valid dates.')).not.toBeInTheDocument();
  });

  it('preserves other domains when a plugin domain is switched off, saves and displays persisted settings', async () => {
    mount();
    await userEvent.click(await screen.findByRole('tab', { name: 'Logging settings' }));
    await userEvent.click(await screen.findByRole('switch', { name: 'Demo devices' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith({ body: { ...settings, plugin_domains_disabled: ['demo'] } }),
    );
    expect(await screen.findByText('Logging settings saved.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Billing' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Resources' })).toBeChecked();
  });

  it('shows a photo that arrives while its entry is open', async () => {
    const page = (state: 'waiting' | 'missing') => ({
      items: [
        {
          ...entry,
          at: new Date().toISOString(),
          photos: [{ camera: 'front', state, reason: state === 'missing' ? 'in_use' : null }],
        },
      ],
      nextCursor: null,
    });
    list.mockResolvedValue(page('waiting'));
    mount();
    await inspect(52);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/This photo has not arrived yet/)).toBeInTheDocument();
    list.mockResolvedValue(page('missing'));
    // Without anybody refreshing the list.
    expect(await within(dialog).findByText('No photo: the camera was in use.')).toBeInTheDocument();
    // Still open when a filter or the next page no longer lists it.
    list.mockResolvedValue({ items: [], nextCursor: null });
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(screen.getByText(/0 events/)).toBeInTheDocument());
    expect(within(dialog).getByText('No photo: the camera was in use.')).toBeInTheDocument();
  });

  it('allows photos on iPads and the notice about them, which means nothing without photos', async () => {
    mount();
    await userEvent.click(await screen.findByRole('tab', { name: 'Logging settings' }));
    const allowed = () => screen.getByRole('switch', { name: /^Allow photos after a wrong PIN/ });
    const notice = () => screen.getByRole('switch', { name: /^Show a notice on the PIN screen/ });
    await waitFor(() => expect(allowed()).toBeChecked());
    expect(screen.getByText(/You are responsible for informing people/)).toBeInTheDocument();
    expect(screen.queryByText(/Inform people in another way/)).not.toBeInTheDocument();
    await userEvent.click(notice());
    expect(screen.getByText(/Inform people in another way/)).toBeInTheDocument();
    await userEvent.click(allowed());
    expect(notice()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith({
        body: { ...settings, pin_photos_allowed: false, pin_photos_notice: false },
      }),
    );
  });

  it('keeps an unsaved domain selection after a save failure', async () => {
    updateSettings.mockRejectedValue(new Error('offline'));
    mount();
    await userEvent.click(await screen.findByRole('tab', { name: 'Logging settings' }));
    await userEvent.click(await screen.findByRole('switch', { name: 'Demo devices' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Settings could not be saved. Your changes are still available.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Demo devices' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
  });

  it('does not request or offer management settings to read-only audit users', async () => {
    permissions.delete('system.settings.manage');
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    expect(getSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole('tab', { name: 'Logging settings' })).not.toBeInTheDocument();
  });

  it('distinguishes failed loading from an empty result and lets the user retry', async () => {
    list.mockRejectedValueOnce(new Error('offline'));
    mount();
    expect(await screen.findByText('Activity could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('No activity found')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ })).toBeInTheDocument();
  });

  it('tells an empty log apart from a filter that matches nothing and clears the filter from there', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue({ items: [], nextCursor: null });
    const { container } = mount();
    expect(await screen.findByText(en.emptyMessage)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Event prefix'), { target: { value: 'resource.' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('No entries match your filters')).toBeInTheDocument();
    await user.click(container.querySelector('[data-cy="audit-log-table-clear-search"]') as HTMLElement);
    await waitFor(() => expect(list.mock.lastCall?.[0]).not.toHaveProperty('eventPrefix'));
    expect(await screen.findByText(en.emptyMessage)).toBeInTheDocument();
  });

  it('keeps the last page, its cards and the pager when a refresh fails, and offers to retry', async () => {
    const { container } = mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    expect(container.querySelector('[data-cy="audit-log-mobile-entries"]')).toHaveTextContent('Laser cutter');
    list.mockRejectedValueOnce(new Error('offline'));
    await act(() => client.refetchQueries());
    const alert = await waitFor(() => {
      const found = container.querySelector('[data-cy="audit-log-refresh-error"]');
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Activity could not be loaded.');
    expect(screen.getByRole('button', { name: /^Actions for .+ \(#52\)$/ })).toBeInTheDocument();
    expect(screen.getByText(/events on this page/)).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(container.querySelector('[data-cy="audit-log-refresh-error"]')).toBeNull());
  });

  it.each(['foo', 'nonsense.created'])('rejects the unknown event prefix %s before requesting it', async (prefix) => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    // Wait for meta to settle, not just to be requested: before it loads, only the shape check applies.
    await waitFor(() => expect(client.getQueryState(UseAuditControllerMetaKeyFn())?.status).toBe('success'));
    fireEvent.change(screen.getByLabelText('Event prefix'), { target: { value: prefix } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Enter a valid event prefix.')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalledWith(expect.objectContaining({ eventPrefix: prefix }));
    expect(screen.queryByText('Activity could not be loaded.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Actions for .+ \(#52\)$/ })).toBeInTheDocument();
  });

  it('shows the prefix validation message with a clear action when the API rejects the prefix', async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    // The demo plugin was unloaded after meta loaded: the API no longer knows its prefix.
    list.mockRejectedValueOnce(
      new ApiError(
        { method: 'GET', url: '/api/audit' },
        {
          body: { message: ['eventPrefix must start with a recognized audit event prefix'], statusCode: 400 },
          ok: false,
          status: 400,
          statusText: 'Bad Request',
          url: '/api/audit',
        },
        'Bad Request',
      ),
    );
    fireEvent.change(screen.getByLabelText('Event prefix'), { target: { value: 'demo.' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Enter a valid event prefix.')).toBeInTheDocument();
    expect(screen.queryByText('Activity could not be loaded.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /^Clear filters/ }));
    expect(await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ })).toBeInTheDocument();
    expect(list.mock.lastCall?.[0]).not.toHaveProperty('eventPrefix');
  });

  it('does not retry a rejected event prefix, so the message shows without the retry backoff', async () => {
    const user = userEvent.setup();
    mount({ retry: 3, retryDelay: 0 });
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    list.mockRejectedValue(
      new ApiError(
        { method: 'GET', url: '/api/audit' },
        {
          body: { message: ['eventPrefix must start with a recognized audit event prefix'], statusCode: 400 },
          ok: false,
          status: 400,
          statusText: 'Bad Request',
          url: '/api/audit',
        },
        'Bad Request',
      ),
    );
    fireEvent.change(screen.getByLabelText('Event prefix'), { target: { value: 'demo.' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Enter a valid event prefix.')).toBeInTheDocument();
    expect(list.mock.calls.filter(([query]) => query?.eventPrefix === 'demo.')).toHaveLength(1);
  });

  it('does not fall back to an unfiltered list when applied filters turn invalid once meta loads', async () => {
    const user = userEvent.setup();
    let resolveMeta: (value: AuditMetaDto) => void = () => undefined;
    getMeta.mockReturnValue(new Promise<AuditMetaDto>((resolve) => (resolveMeta = resolve)));
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    fireEvent.change(screen.getByLabelText('Event prefix'), { target: { value: 'foo' } });
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ eventPrefix: 'foo' })));
    const requestsBefore = list.mock.calls.length;
    resolveMeta(meta);
    expect(await screen.findByText('Enter a valid event prefix.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions for .+ \(#52\)$/ })).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(requestsBefore);
    // The list query is off, not failed, so only the filter error keeps the export from running unfiltered.
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled();
  });

  it('keeps the load error and retry for a 400 that is not about the event prefix', async () => {
    list.mockRejectedValueOnce(
      new ApiError(
        { method: 'GET', url: '/api/audit' },
        {
          body: { message: ['actorId must be a positive integer'], statusCode: 400 },
          ok: false,
          status: 400,
          statusText: 'Bad Request',
          url: '/api/audit',
        },
        'Bad Request',
      ),
    );
    mount();
    expect(await screen.findByText('Activity could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('Enter a valid event prefix.')).not.toBeInTheDocument();
  });
});

it('exports filtered audit entries as CSV and revokes the download URL', async () => {
  list.mockResolvedValue({ items: [entry], nextCursor: null });
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn();
      static revokeObjectURL = vi.fn();
    },
  );
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:audit-export');
  const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.download).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(this.href).toBe('blob:audit-export');
  });
  try {
    mount();
    await screen.findAllByText('Laser cutter');
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    const blob = createUrl.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('text/csv;charset=utf-8');
    const csv = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(csv).toContain('maintenance_schedule.updated');
    expect(csv).toContain('Workshop admin');
    expect(csv).toContain('Laser cutter');
    expect(revokeUrl).toHaveBeenCalledWith('blob:audit-export');
  } finally {
    createUrl.mockRestore();
    revokeUrl.mockRestore();
    download.mockRestore();
  }
});

it('reports an export failure and allows retry without downloading partial data', async () => {
  mount();
  await screen.findAllByText('Laser cutter');
  list.mockRejectedValue(new Error('Offline'));
  await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
  expect(await screen.findByText('Export failed. Please try again.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Export CSV' })).not.toBeDisabled();
});

it('labels the recorded details of MQTT explorer events in both languages', () => {
  const translate = (strings: typeof en) => (key: string) =>
    strings.fields[JSON.parse(key.slice('fields['.length, -1)) as keyof typeof strings.fields];
  expect(['topic', 'size', 'qos', 'retain'].map((field) => auditLabel('fields', field, translate(en)))).toEqual([
    'Topic',
    'Size (bytes)',
    'QoS',
    'Retain',
  ]);
  expect(['topic', 'size', 'qos', 'retain'].map((field) => auditLabel('fields', field, translate(de)))).toEqual([
    'Thema',
    'Größe (Bytes)',
    'QoS',
    'Nachricht behalten (retain)',
  ]);
});

it('labels the details of a license key the license server added or removed in both languages', () => {
  const translate = (strings: typeof en) => (key: string) => {
    const [, section, value] = /^(\w+)\[(.*)\]$/.exec(key) ?? [];
    if (section) return (strings as unknown as Record<string, Record<string, string>>)[section][JSON.parse(value)];
    const [, field, fieldValue] = /^fieldValues\.(\w+)\[(.*)\]$/.exec(key) ?? [];
    return (strings.fieldValues as Record<string, Record<string, string>>)[field][JSON.parse(fieldValue)];
  };
  const fields = ['settingKey', 'licenseId', 'licenseKeyId', 'licenseKeyKind', 'origin'];
  for (const strings of [en, de]) {
    for (const field of fields) expect(auditLabel('fields', field, translate(strings))).not.toBe(humanize(field));
  }
  expect(auditLabel('fields', 'licenseId', translate(de))).toBe('Lizenz-ID');
  expect(auditValue('origin', 'license-server', translate(en))).toBe('License server');
  expect(auditValue('origin', 'license-server', translate(de))).toBe('Lizenzserver');
  expect(auditLabel('events', 'settings.managed_license_key.added', translate(de))).toBe(
    'Lizenzschlüssel vom Lizenzserver hinzugefügt',
  );
});

it('labels the verification email resend apart from the password reset request in both languages', () => {
  const translate = (strings: typeof en) => (key: string) => {
    const [, section, value] = /^(\w+)\[(.*)\]$/.exec(key) ?? [];
    return (strings as unknown as Record<string, Record<string, string>>)[section][JSON.parse(value)];
  };
  expect(auditLabel('events', 'identity.verification_email_resent', translate(en))).toBe('Verification email resent');
  expect(auditLabel('events', 'identity.verification_email_resent', translate(de))).toBe(
    'Bestätigungs-E-Mail erneut gesendet',
  );
  expect(auditLabel('events', 'identity.password_reset_requested', translate(en))).toBe('Password reset requested');
  expect(auditLabel('events', 'identity.user_unlocked', translate(en))).toBe('User unlocked');
  expect(auditLabel('events', 'identity.user_unlocked', translate(de))).toBe('Benutzer entsperrt');
});

it('labels every flow audit event, target and detail field in both languages', () => {
  const translate = (strings: typeof en) => (key: string) => {
    const [, section, value] = /^(\w+)\[(.*)\]$/.exec(key) ?? [];
    return (strings as unknown as Record<string, Record<string, string>>)[section][JSON.parse(value)];
  };
  const events = {
    'resource_flow.created': ['Resource flow created', 'Ressourcen-Flow erstellt'],
    'resource_flow.details_updated': ['Resource flow details updated', 'Details eines Ressourcen-Flows geändert'],
    'resource_flow.updated': ['Resource flow updated', 'Ressourcen-Flow geändert'],
    'resource_flow.deleted': ['Resource flow deleted', 'Ressourcen-Flow gelöscht'],
    'flow.created': ['Global flow created', 'Globaler Flow erstellt'],
    'flow.updated': ['Global flow updated', 'Globaler Flow geändert'],
    'flow.deleted': ['Global flow deleted', 'Globaler Flow gelöscht'],
    'flow.canvas_updated': ['Global flow canvas updated', 'Canvas eines globalen Flows geändert'],
    'flow_variable.set': ['Flow variable set', 'Flow-Variable gesetzt'],
    'flow_variable.deleted': ['Flow variable deleted', 'Flow-Variable gelöscht'],
  };
  for (const [action, [english, german]] of Object.entries(events)) {
    expect(auditLabel('events', action, translate(en))).toBe(english);
    expect(auditLabel('events', action, translate(de))).toBe(german);
  }
  expect(auditLabel('targets', 'flow', translate(en))).toBe('Global flow');
  expect(auditLabel('targets', 'flow', translate(de))).toBe('Globaler Flow');
  // Detail fields added for flow events; each needs its own label rather than the humanized key.
  const fields = [
    'flowName',
    'flowId',
    'nodeCount',
    'edgeCount',
    'snapshot',
    'snapshotDetail',
    'addedNodes',
    'removedNodes',
    'changedNodes',
    'addedEdges',
    'removedEdges',
    'addedNodeCount',
    'removedNodeCount',
    'changedNodeCount',
    'addedEdgeCount',
    'removedEdgeCount',
    'flowNodeCount',
    'flowEdgeCount',
    'scope',
    'key',
    'valueType',
    'before.nodeCount',
    'after.nodeCount',
    'before.edgeCount',
    'after.edgeCount',
    'before.snapshot',
    'before.value',
    'after.value',
    'before.name',
    'after.name',
    'before.enabled',
    'after.enabled',
    'before.description',
    'after.description',
  ];
  // English labels that are already the humanized key.
  const humanizedInEnglish = ['scope', 'key'];
  for (const field of fields) {
    for (const strings of [en, de]) {
      expect(strings.fields).toHaveProperty([field]);
      const label = auditLabel('fields', field, translate(strings));
      expect(label.trim()).not.toBe('');
      if (strings === de || !humanizedInEnglish.includes(field)) expect(label).not.toBe(humanize(field));
    }
  }
  expect(auditLabel('fields', 'snapshot', translate(en))).toBe('Flow (JSON)');
  expect(auditLabel('fields', 'before.snapshot', translate(de))).toBe('Vorheriger Flow (JSON)');
});

it('shows a global flow audit entry with its recorded flow name and a readable previous-flow snapshot', async () => {
  list.mockResolvedValue({
    items: [
      {
        ...entry,
        id: 31,
        action: 'flow.deleted',
        subjectType: 'flow',
        subjectId: 3,
        subjectLabel: 'Door bell',
        subjectLabelSource: 'recorded',
        details: {
          'before.name': 'Door bell',
          'before.nodeCount': 2,
          'before.snapshot': '{"nodes":[{"id":"a","type":"output.http"}],"edges":[]}',
          snapshotDetail: 'no_data',
        },
      },
    ],
    nextCursor: null,
  });
  mount();
  await inspect(31);
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getAllByText('Global flow deleted').length).toBeGreaterThan(0);
  expect(within(dialog).getAllByText('Door bell').length).toBeGreaterThan(0);
  expect(within(dialog).getAllByText(/"type": "output.http"/).length).toBeGreaterThan(0);
  expect(within(dialog).getByText('Previous flow detail level')).toBeInTheDocument();
});

it('labels the audit events, details and outcomes of HTTP and MQTT devices in both languages', () => {
  for (const strings of [en, de]) {
    const { events, targets, fields, fieldValues } = strings as unknown as Record<string, Record<string, unknown>>;
    for (const what of ['created', 'updated', 'deleted', 'action_tested']) {
      expect(events[`custom_device.${what}`]).toBeTruthy();
    }
    expect(targets['custom-device']).toBeTruthy();
    for (const field of [
      ...['deviceId', 'deviceName', 'connections', 'states', 'events', 'actions'],
      ...['actionName', 'target', 'actionOutcome'],
    ]) {
      expect(fields[field]).toBeTruthy();
    }
    expect(Object.keys(fieldValues.actionOutcome as object)).toEqual([
      'confirmed',
      'sent',
      'rejected',
      'unconfirmed',
      'refused',
      'unreachable',
    ]);
  }
});

it('labels a provider setting whose value was left out by the setting in both languages', () => {
  const translate = (strings: typeof en) => (key: string, params?: Record<string, unknown>) => {
    const [, section, value] = /^(\w+)\[(.*)\]$/.exec(key) ?? [];
    if (section) return (strings as unknown as Record<string, Record<string, string>>)[section][JSON.parse(value)];
    const [, measure] = key.split('.');
    return strings.omittedSetting[measure as 'count'].replace('{{field}}', String(params?.field));
  };
  const length = 'configuration.omitted.endSessionURL.byteLength';
  expect(auditLabel('fields', length, translate(en))).toBe('End-session endpoint: value left out, length in bytes');
  expect(auditLabel('fields', length, translate(de))).toBe('End-Session-Endpunkt: Wert weggelassen, Länge in Bytes');
  expect(auditLabel('fields', 'configuration.omitted.scopes.count', translate(en))).toBe(
    'Requested scopes: values left out, number of entries',
  );
});
describe('Refresh', () => {
  const refresh = () => userEvent.click(screen.getByRole('button', { name: en.refresh }));

  it('asks for the first page again and shows what is new', async () => {
    list.mockResolvedValue({ items: [entry], nextCursor: undefined });
    mount();
    await screen.findByText('Laser cutter');
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValue({ items: [{ ...entry, id: 53, subjectLabel: 'New lathe' }], nextCursor: undefined });
    await refresh();

    expect(await screen.findByText('New lathe')).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('goes from an older page to the first one, with the same filter and sort', async () => {
    list.mockImplementation(async ({ beforeId }) => ({
      items: [{ ...entry, id: beforeId ? 52 : 50 }],
      nextCursor: beforeId ? null : 51,
    }));
    mount();
    await screen.findByRole('button', { name: /^Actions for .+ \(#50\)$/ });
    await userEvent.click(screen.getByRole('button', { name: 'More filters' }));
    await userEvent.type(screen.getByLabelText('Actor ID'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await userEvent.click(screen.getByRole('columnheader', { name: /Time/ }));
    // Oldest first, the next page holds newer events.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Newer' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }));
    await screen.findByRole('button', { name: /^Actions for .+ \(#52\)$/ });
    list.mockClear();

    await refresh();
    expect(await screen.findByText(/^Page 1/)).toBeInTheDocument();
    await screen.findByRole('button', { name: /^Actions for .+ \(#50\)$/ });
    // Only the first page is asked for, not the one that was left.
    expect(list).toHaveBeenCalledOnce();
    expect(list.mock.lastCall?.[0]).toMatchObject({ actorId: 7, sortDirection: 'asc' });
    expect(list.mock.lastCall?.[0].beforeId).toBeUndefined();
  });
});
