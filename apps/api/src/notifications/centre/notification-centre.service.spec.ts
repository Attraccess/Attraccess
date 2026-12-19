import type { NotificationCentreLiveTopicsProvider } from './notification-centre-live-topics.provider';
import { NOTIFICATION_RETENTION_DAYS, NotificationCentreService } from './notification-centre.service';
import type { UserNotificationStore } from './user-notification-store.port';

describe('NotificationCentreService', () => {
  const store = {
    insertMany: jest.fn().mockResolvedValue(undefined),
    upsertAlertEntries: jest.fn().mockResolvedValue(undefined),
    resolveAlertEntries: jest.fn().mockResolvedValue([1]),
    list: jest.fn(),
    unreadCount: jest.fn(),
    markRead: jest.fn().mockResolvedValue(true),
    markAllRead: jest.fn().mockResolvedValue(2),
    deleteCreatedBefore: jest.fn(),
  };
  const live = { emit: jest.fn() };
  const service = new NotificationCentreService(
    store as unknown as UserNotificationStore,
    live as unknown as NotificationCentreLiveTopicsProvider,
  );
  const entry = { userId: 4, category: 'messages', title: 't', body: 'b', url: null, severity: 'info' as const };

  beforeEach(() => jest.clearAllMocks());

  it('stores entries and tells the users tabs', async () => {
    await service.record([entry, { ...entry, userId: 5 }]);

    expect(store.insertMany).toHaveBeenCalledTimes(1);
    expect(live.emit).toHaveBeenCalledWith([4, 5], { eventType: 'changed', reason: 'entries' });
  });

  it('never fails the notification when storing fails', async () => {
    store.insertMany.mockRejectedValueOnce(new Error('db down'));
    store.upsertAlertEntries.mockRejectedValueOnce(new Error('db down'));
    store.resolveAlertEntries.mockRejectedValueOnce(new Error('db down'));

    await expect(service.record([entry])).resolves.toBeUndefined();
    await expect(service.recordAlert('k', [entry])).resolves.toBeUndefined();
    await expect(service.resolveAlert('k', [9])).resolves.toBeUndefined();
    expect(live.emit).toHaveBeenCalledWith([9], { eventType: 'changed', reason: 'alerts' });
  });

  it('tells the entry owners and the fixers when an alert resolves', async () => {
    await service.resolveAlert('k', [1, 2]);

    expect(live.emit).toHaveBeenCalledWith([1, 1, 2], { eventType: 'changed', reason: 'alerts' });
  });

  it('deletes entries older than the retention in batches', async () => {
    const now = new Date('2026-12-19T00:00:00Z');
    service.clock = () => now;
    store.deleteCreatedBefore.mockResolvedValueOnce(1000).mockResolvedValueOnce(3);

    expect(await service.deleteExpired()).toBe(1003);
    expect(store.deleteCreatedBefore).toHaveBeenCalledWith(
      new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 86_400_000),
      1000,
    );
  });

  it('keeps going when retention fails', async () => {
    store.deleteCreatedBefore.mockRejectedValueOnce(new Error('db down'));

    await expect(service.deleteExpired()).resolves.toBe(0);
  });
});
