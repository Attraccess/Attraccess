import { AUDIT_RECORDER } from '../../../audit/recorder/audit-event';
import { Test, TestingModule } from '@nestjs/testing';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IntroductionHistoryAction } from '@attraccess/application-models';
import { ResourceGroupsIntroductionsService } from './resourceGroups.introductions.service';
import { NotificationDispatchService } from '../../../notifications/notification-dispatch.service';
import { NotificationCategory } from '../../../notifications/notification-types';
import { RESOURCE_INTRODUCTION_STORE } from '../../introductions/resource-introduction-store.port';
import { ResourceRetrainingService } from '../../retraining/resourceRetraining.service';

const flushNotifications = () => new Promise((resolve) => setImmediate(resolve));

describe('ResourceGroupsIntroductionsService notifications', () => {
  let service: ResourceGroupsIntroductionsService;
  let store: Record<string, jest.Mock>;
  let notifications: { dispatchToUser: jest.Mock; sendEmailTemplate: jest.Mock };
  let retraining: { getIntroductionRetrainingStatus: jest.Mock };
  let audit: { record: jest.Mock };

  beforeEach(async () => {
    store = {
      findOfGroupUser: jest.fn().mockResolvedValue(null),
      lastHistoryItem: jest.fn().mockResolvedValue(null),
      createForGroup: jest.fn().mockImplementation(async () => ({ id: 10 })),
      setTutor: jest.fn(),
      addHistoryItem: jest.fn().mockImplementation(async (introductionId, action, comment, performedByUserId) => ({
        id: 20,
        introductionId,
        action,
        comment: comment ?? null,
        performedByUserId,
        createdAt: new Date(),
      })),
      listForGroup: jest.fn(),
      historyOfGroupUser: jest.fn(),
      findGroupName: jest.fn().mockResolvedValue('Wood shop'),
    };
    notifications = { dispatchToUser: jest.fn().mockResolvedValue(undefined), sendEmailTemplate: jest.fn() };
    retraining = { getIntroductionRetrainingStatus: jest.fn().mockResolvedValue({ isDue: false }) };
    audit = { record: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ResourceGroupsIntroductionsService,
        { provide: RESOURCE_INTRODUCTION_STORE, useValue: store },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: NotificationDispatchService, useValue: notifications },
        { provide: ResourceRetrainingService, useValue: retraining },
        { provide: AUDIT_RECORDER, useValue: audit },
      ],
    }).compile();

    service = module.get(ResourceGroupsIntroductionsService);
    audit.record.mockClear();
  });

  const texts = (locale: string) => {
    const request = notifications.dispatchToUser.mock.calls[0][1];
    return { title: request.title({ locale }), body: request.body({ locale }) };
  };

  it('sets the tutor of this grant when a concurrent request created the introduction with another one', async () => {
    store.createForGroup.mockResolvedValue({ id: 10, tutorUserId: 4 });
    await service.grant(5, 3, undefined, { tutorUserId: 6 });
    expect(store.setTutor).toHaveBeenCalledWith(10, 6);
  });

  it('notifies the user with the group name when a group introduction is granted', async () => {
    await service.grant(5, 3);
    await flushNotifications();

    expect(store.findGroupName).toHaveBeenCalledWith(5);
    expect(notifications.dispatchToUser).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        category: NotificationCategory.ACCESS_CHANGES,
        url: '/resource-groups/5',
        dedupeKey: 'group-introduction-5-3-granted',
      }),
    );
    expect(texts('en')).toEqual({
      title: 'Your group access changed',
      body: 'You received an introduction for group "Wood shop".',
    });
    expect(texts('de')).toEqual({
      title: 'Ihr Gruppenzugriff hat sich geändert',
      body: 'Sie haben eine Einweisung für die Gruppe „Wood shop“ erhalten.',
    });
    const request = notifications.dispatchToUser.mock.calls[0][1];
    await request.sendEmail({ id: 3, email: 'user@example.com' }, 'de');
    expect(notifications.sendEmailTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 3 }),
      NotificationCategory.ACCESS_CHANGES,
      {
        accessChange: {
          title: 'Ihr Gruppenzugriff hat sich geändert',
          body: 'Sie haben eine Einweisung für die Gruppe „Wood shop“ erhalten.',
          url: '/resource-groups/5',
        },
      },
    );
  });

  it('falls back to #<id> when the group no longer exists', async () => {
    store.findGroupName.mockResolvedValue(null);

    await service.grant(5, 3);
    await flushNotifications();

    expect(texts('en').body).toBe('You received an introduction for group "#5".');
  });

  it('records the acting user for a granted introduction', async () => {
    await service.grant(5, 3, undefined, { performedByUserId: 9 });

    expect(store.addHistoryItem).toHaveBeenCalledWith(10, expect.any(String), undefined, 9);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'resource',
        action: 'introduction.granted',
        actor: expect.objectContaining({ id: 9 }),
        subject: expect.objectContaining({ type: 'resource_group', id: 5 }),
        details: { recipientUserId: 3 },
      }),
    );
  });

  it('records a cleared event only when the renewed group introduction was due', async () => {
    store.findOfGroupUser.mockResolvedValue({ id: 10, receiverUser: { id: 3 } });
    retraining.getIntroductionRetrainingStatus
      .mockResolvedValueOnce({ isDue: true })
      .mockResolvedValueOnce({ isDue: false });

    await service.grant(5, 3);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'resource',
        action: 'retraining.cleared',
        subject: expect.objectContaining({ type: 'resource_group', id: 5 }),
        details: { introductionId: 10, usageUserId: 3 },
      }),
    );
  });

  it('does not clear a group introduction when inactivity remains due after renewal', async () => {
    store.findOfGroupUser.mockResolvedValue({ id: 10, receiverUser: { id: 3 } });
    retraining.getIntroductionRetrainingStatus.mockResolvedValue({ isDue: true });

    await service.grant(5, 3);

    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records the acting user for a revoked introduction', async () => {
    store.findOfGroupUser.mockResolvedValue({ id: 10, receiverUser: { id: 3 } });

    await service.revoke(5, 3, undefined, { performedByUserId: 9 });

    expect(store.addHistoryItem).toHaveBeenCalledWith(10, expect.any(String), undefined, 9);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'resource',
        action: 'introduction.revoked',
        actor: expect.objectContaining({ id: 9 }),
      }),
    );
  });

  it('does not notify when a group introduction is granted twice without an effective access change', async () => {
    store.findOfGroupUser.mockResolvedValue({ id: 10, receiverUser: { id: 3 } });
    store.lastHistoryItem.mockResolvedValue({ id: 19, action: IntroductionHistoryAction.GRANT });

    await service.grant(5, 3);
    await flushNotifications();

    expect(notifications.dispatchToUser).not.toHaveBeenCalled();
    expect(store.findGroupName).not.toHaveBeenCalled();
  });

  it('notifies the user when a group introduction is revoked', async () => {
    store.findOfGroupUser.mockResolvedValue({ id: 10, receiverUser: { id: 3 } });
    store.lastHistoryItem.mockResolvedValue({ id: 19, action: IntroductionHistoryAction.GRANT });

    await service.revoke(5, 3);
    await flushNotifications();

    expect(notifications.dispatchToUser).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        category: NotificationCategory.ACCESS_CHANGES,
        url: '/resource-groups/5',
        sendEmail: expect.any(Function),
      }),
    );
    expect(texts('en').body).toBe('Your introduction for group "Wood shop" was revoked.');
    expect(texts('de').body).toBe('Ihre Einweisung für die Gruppe „Wood shop“ wurde widerrufen.');
  });

  it('does not notify when a group introduction is revoked twice without an effective access change', async () => {
    store.findOfGroupUser.mockResolvedValue({ id: 10, receiverUser: { id: 3 } });
    store.lastHistoryItem.mockResolvedValue({ id: 19, action: IntroductionHistoryAction.REVOKE });

    await service.revoke(5, 3);
    await flushNotifications();

    expect(notifications.dispatchToUser).not.toHaveBeenCalled();
    expect(store.findGroupName).not.toHaveBeenCalled();
  });

  it('does not notify when revoking a group introduction that was never granted', async () => {
    await service.revoke(5, 3);
    await flushNotifications();

    expect(notifications.dispatchToUser).not.toHaveBeenCalled();
    expect(store.findGroupName).not.toHaveBeenCalled();
  });
});
