import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationCentreLive } from './NotificationCentreLive';

const hoisted = vi.hoisted(() => ({
  subscription: undefined as { topic: string; enabled: boolean; onUpdate: (event: unknown) => void } | undefined,
  invalidate: vi.fn(),
}));

vi.mock('../../../utils/live-updates', () => ({
  useLiveUpdates: (props: { topic: string; enabled: boolean; onUpdate: (event: unknown) => void }) => {
    hoisted.subscription = props;
  },
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: hoisted.invalidate }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useNotificationsListCentreKey: 'NotificationsListCentre',
  useNotificationsCentreUnreadCountKey: 'NotificationsCentreUnreadCount',
  useSystemAlertsListOpenKey: 'SystemAlertsListOpen',
}));

const invalidated = () => hoisted.invalidate.mock.calls.map(([filter]) => filter.queryKey[0]);

describe('NotificationCentreLive', () => {
  beforeEach(() => hoisted.invalidate.mockReset());

  it('listens to the notification centre topic only while enabled', () => {
    render(<NotificationCentreLive enabled={false} />);
    expect(hoisted.subscription).toMatchObject({ topic: 'notification-centre', enabled: false });
  });

  it('refreshes the list and the unread count when entries change', () => {
    render(<NotificationCentreLive enabled />);
    hoisted.subscription?.onUpdate({ eventType: 'changed', reason: 'entries' });

    expect(invalidated()).toEqual(['NotificationsListCentre', 'NotificationsCentreUnreadCount']);
  });

  it('also refreshes the system alert banner when alerts change', () => {
    render(<NotificationCentreLive enabled />);
    hoisted.subscription?.onUpdate({ eventType: 'changed', reason: 'alerts' });

    expect(invalidated()).toContain('SystemAlertsListOpen');
  });
});
