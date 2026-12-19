import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationBell } from './NotificationBell';
import { NOTIFICATION_CENTRE_POLL_MS } from './notificationCentrePolling';
import { setNotificationCentreOpen, useNotificationCentreOpenState } from './useNotificationCentreOpenState';

const hoisted = vi.hoisted(() => ({ count: 0, options: undefined as Record<string, unknown> | undefined }));

vi.mock('@attraccess/react-query-client', () => ({
  useNotificationsCentreUnreadCount: (_clientOptions: unknown, _key: unknown, options: Record<string, unknown>) => {
    hoisted.options = options;
    return { data: { count: hoisted.count } };
  },
}));

function OpenState() {
  const [isOpen] = useNotificationCentreOpenState();
  return <span>{isOpen ? 'centre open' : 'centre closed'}</span>;
}

describe('NotificationBell', () => {
  afterEach(() => setNotificationCentreOpen(false));

  it('names the bell without a badge while everything is read', () => {
    hoisted.count = 0;
    render(<NotificationBell />);

    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(document.querySelector('[data-cy="notification-bell-badge"]')).toBeNull();
  });

  it('shows the unread count in its badge and its accessible name, and polls at most every minute', () => {
    hoisted.count = 120;
    render(<NotificationBell />);

    expect(screen.getByRole('button', { name: 'Notifications, 120 unread' })).toBeInTheDocument();
    expect(document.querySelector('[data-cy="notification-bell-badge"]')).toHaveTextContent('99+');
    expect(hoisted.options).toMatchObject({ refetchInterval: NOTIFICATION_CENTRE_POLL_MS });
    expect(NOTIFICATION_CENTRE_POLL_MS).toBeLessThanOrEqual(60_000);
  });

  it('opens the notification centre', async () => {
    hoisted.count = 1;
    render(
      <>
        <NotificationBell />
        <OpenState />
      </>,
    );

    await userEvent.setup().click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));

    expect(screen.getByText('centre open')).toBeInTheDocument();
  });
});
