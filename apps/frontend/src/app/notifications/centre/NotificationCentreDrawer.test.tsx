import '@testing-library/jest-dom/vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserNotificationDto, UserNotificationSeverity } from '@attraccess/react-query-client';
import { NotificationCentreDrawer } from './NotificationCentreDrawer';
import { setNotificationCentreOpen } from './useNotificationCentreOpenState';

const hoisted = vi.hoisted(() => ({
  entries: [] as UserNotificationDto[],
  isLoading: false,
  isError: false,
  unreadCount: 0,
  pluginCategories: [] as { category: string; pluginName: string; label: { en: string; de: string } }[],
  refetch: vi.fn(),
  listOptions: undefined as Record<string, unknown> | undefined,
  markRead: vi.fn(),
  markAllRead: vi.fn(),
  navigate: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useNotificationsListCentreKey: 'NotificationsListCentre',
  useNotificationsCentreUnreadCountKey: 'NotificationsCentreUnreadCount',
  useNotificationsListCentreInfinite: (_clientOptions: unknown, _key: unknown, options: Record<string, unknown>) => {
    hoisted.listOptions = options;
    return {
      isLoading: hoisted.isLoading,
      isError: hoisted.isError,
      isFetching: false,
      refetch: hoisted.refetch,
      data: hoisted.isLoading || hoisted.isError ? undefined : { pages: [{ data: hoisted.entries }] },
      hasNextPage: false,
      fetchNextPage: vi.fn(),
    };
  },
  useNotificationsCentreUnreadCount: () => ({ data: { count: hoisted.unreadCount } }),
  useNotificationsGetPreferences: (_clientOptions: unknown, _key: unknown, options: { enabled?: boolean }) => ({
    data: options.enabled ? { categories: [], pluginCategories: hoisted.pluginCategories } : undefined,
  }),
  useNotificationsCentreMarkRead: () => ({ mutate: hoisted.markRead }),
  useNotificationsCentreMarkAllRead: () => ({ mutate: hoisted.markAllRead, isPending: false }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: hoisted.invalidate }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => hoisted.navigate }));

const entry = (overrides: Partial<UserNotificationDto>): UserNotificationDto => ({
  id: 1,
  category: 'messages',
  title: 'New message from Alice',
  body: 'Hello there',
  url: '/messages?conversation=10',
  severity: 'info' as UserNotificationSeverity,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  readAt: null,
  alertKey: null,
  resolvedAt: null,
  alert: null,
  ...overrides,
});

function openCentre() {
  act(() => setNotificationCentreOpen(true));
  return screen.findByRole('dialog');
}

describe('NotificationCentreDrawer', () => {
  beforeEach(() => {
    hoisted.entries = [];
    hoisted.isLoading = false;
    hoisted.isError = false;
    hoisted.unreadCount = 0;
    hoisted.pluginCategories = [];
  });
  afterEach(() => {
    act(() => setNotificationCentreOpen(false));
    vi.clearAllMocks();
  });

  it('loads nothing until it is opened', () => {
    render(<NotificationCentreDrawer />);
    expect(hoisted.listOptions).toMatchObject({ enabled: false });
  });

  it('says so when there is nothing to show', async () => {
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    expect(within(dialog).getByText('No notifications yet.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
  });

  it('marks an entry read and follows its link when it is opened', async () => {
    hoisted.entries = [entry({})];
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    await userEvent.setup().click(within(dialog).getByRole('button', { name: /New message from Alice/ }));

    expect(hoisted.markRead).toHaveBeenCalledWith({ path: { id: 1 } });
    expect(hoisted.navigate).toHaveBeenCalledWith('/messages?conversation=10');
  });

  it('does not mark a read entry again', async () => {
    hoisted.entries = [entry({ readAt: new Date().toISOString(), url: null })];
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    await userEvent.setup().click(within(dialog).getByRole('button', { name: /New message from Alice/ }));

    expect(hoisted.markRead).not.toHaveBeenCalled();
    expect(hoisted.navigate).not.toHaveBeenCalled();
  });

  it('shows how long and how often an open system alert failed, with a way to fix it', async () => {
    hoisted.entries = [
      entry({
        id: 7,
        category: 'system_alerts',
        severity: 'critical' as UserNotificationSeverity,
        title: 'Email cannot be sent',
        url: '/settings/email',
        alertKey: 'email.smtp.delivery_failed',
        alert: {
          key: 'email.smtp.delivery_failed',
          firstSeenAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
          lastSeenAt: new Date().toISOString(),
          occurrenceCount: 5,
        },
      }),
    ];
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    const alert = within(dialog).getByText('Email cannot be sent').closest('li') as HTMLElement;
    expect(within(alert).getByText('Critical')).toBeInTheDocument();
    expect(within(alert).getByText('System alerts')).toBeInTheDocument();
    expect(within(alert).getByText('Reported 5 times')).toBeInTheDocument();
    expect(within(alert).getByText(/First seen 2 hours ago/)).toBeInTheDocument();

    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Fix it' }));
    expect(hoisted.markRead).toHaveBeenCalledWith({ path: { id: 7 } });
    expect(hoisted.navigate).toHaveBeenCalledWith('/settings/email');
  });

  it('says "once" for an alert reported a single time', async () => {
    hoisted.entries = [
      entry({
        category: 'system_alerts',
        severity: 'critical' as UserNotificationSeverity,
        title: 'MQTT broker unreachable',
        alertKey: 'mqtt.server.unreachable:server:1',
        alert: {
          key: 'mqtt.server.unreachable:server:1',
          firstSeenAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          occurrenceCount: 1,
        },
      }),
    ];
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    expect(within(dialog).getByText('Reported once')).toBeInTheDocument();
  });

  it('shows no severity for a notification that is not a system alert', async () => {
    hoisted.entries = [
      entry({ category: 'account_security', severity: 'warning' as UserNotificationSeverity, title: 'Code used' }),
    ];
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    expect(within(dialog).getByText('Code used')).toBeInTheDocument();
    expect(within(dialog).queryByText('Warning')).not.toBeInTheDocument();
  });

  it('marks everything read', async () => {
    hoisted.entries = [entry({})];
    hoisted.unreadCount = 1;
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Mark all as read' }));

    expect(hoisted.markAllRead).toHaveBeenCalledWith({});
  });

  it('offers "Mark all as read" while unread entries exist beyond the loaded pages', async () => {
    hoisted.entries = [entry({ readAt: new Date().toISOString() })];
    hoisted.unreadCount = 3;
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    expect(within(dialog).getByRole('button', { name: 'Mark all as read' })).toBeEnabled();
  });

  it('names a plugin category by the label its plugin declared', async () => {
    hoisted.pluginCategories = [
      {
        category: 'plugin.fabreader.card_low',
        pluginName: 'fabreader',
        label: { en: 'Card balance low', de: 'Guthaben niedrig' },
      },
    ];
    hoisted.entries = [
      entry({ id: 2, category: 'plugin.fabreader.card_low', title: 'Top up soon' }),
      entry({ id: 3, category: 'plugin.unknown.thing', title: 'Something else' }),
    ];
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    const plugin = within(dialog).getByText('Top up soon').closest('li') as HTMLElement;
    expect(within(plugin).getByText('Card balance low')).toBeInTheDocument();
    const unknown = within(dialog).getByText('Something else').closest('li') as HTMLElement;
    expect(within(unknown).getByText('Notification')).toBeInTheDocument();
  });

  it('shows a labelled spinner while the notifications load', async () => {
    hoisted.isLoading = true;
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    expect(within(dialog).getByLabelText('Loading notifications')).toBeInTheDocument();
    expect(within(dialog).queryByText('No notifications yet.')).not.toBeInTheDocument();
  });

  it('says when the notifications could not be loaded and lets the user try again', async () => {
    hoisted.isError = true;
    render(<NotificationCentreDrawer />);
    const dialog = await openCentre();

    expect(within(dialog).getByText('The notifications could not be loaded.')).toBeInTheDocument();
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(hoisted.refetch).toHaveBeenCalled();
  });
});
