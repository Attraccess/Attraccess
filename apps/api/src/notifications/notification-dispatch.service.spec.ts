import { createTranslator } from '../i18n/translate';
import { SettingsService } from '../settings/settings.service';
import { Test, TestingModule } from '@nestjs/testing';
import { Logger } from '@nestjs/common';
import { NotificationRecipient } from '@attraccess/application-models';
import { NotificationDispatchService } from './notification-dispatch.service';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationLiveService } from './notification-live.service';
import { NotificationCategory, NotificationChannel } from './notification-types';
import { PushService } from '../push/push.service';
import { EmailService } from '../email/email.service';
import { SecurityNoticeEmailService } from '../email/security-notice-email.service';
import { SessionEndingSoonEmailService } from '../email/session-ending-soon-email.service';
import { EMAIL_RECIPIENT_DIRECTORY } from '../email/email-recipient-directory.port';
import { NotificationCentreService } from './centre/notification-centre.service';

describe('NotificationDispatchService', () => {
  let service: NotificationDispatchService;
  let securityEmail: { send: jest.Mock };
  let centre: { record: jest.Mock; recordAlert: jest.Mock };
  const settings = { resolveLanguage: jest.fn(async (locale: string | undefined) => locale?.trim() || 'en') };
  let preferences: { isChannelEnabled: jest.Mock };
  let directory: { findById: jest.Mock };
  let push: { sendToUser: jest.Mock };
  let live: { emitToUser: jest.Mock; isUserPresent: jest.Mock };
  let email: {
    sendMaintenanceRequestedEmail: jest.Mock;
    sendResourceTakeoverEmail: jest.Mock;
    sendAccessChangeEmail: jest.Mock;
    sendResourceSessionEndedEmail: jest.Mock;
  };

  const recipient = { locale: 'en', id: 2, email: 'recipient@example.com' } as NotificationRecipient;

  beforeEach(async () => {
    settings.resolveLanguage.mockImplementation(async (locale) => locale?.trim() || 'en');
    preferences = { isChannelEnabled: jest.fn().mockResolvedValue(true) };
    directory = { findById: jest.fn().mockResolvedValue(null) };
    push = { sendToUser: jest.fn().mockResolvedValue(undefined) };
    live = { emitToUser: jest.fn(), isUserPresent: jest.fn().mockReturnValue(true) };
    email = {
      sendMaintenanceRequestedEmail: jest.fn(),
      sendResourceTakeoverEmail: jest.fn().mockResolvedValue(undefined),
      sendAccessChangeEmail: jest.fn(),
      sendResourceSessionEndedEmail: jest.fn(),
    };

    securityEmail = { send: jest.fn().mockResolvedValue(undefined) };
    centre = { record: jest.fn().mockResolvedValue(undefined), recordAlert: jest.fn().mockResolvedValue(undefined) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationDispatchService,
        { provide: SettingsService, useValue: settings },
        { provide: NotificationPreferenceService, useValue: preferences },
        { provide: PushService, useValue: push },
        { provide: NotificationLiveService, useValue: live },
        { provide: EmailService, useValue: email },
        { provide: SessionEndingSoonEmailService, useValue: { send: jest.fn() } },
        { provide: SecurityNoticeEmailService, useValue: securityEmail },
        { provide: EMAIL_RECIPIENT_DIRECTORY, useValue: directory },
        { provide: NotificationCentreService, useValue: centre },
      ],
    }).compile();

    service = module.get(NotificationDispatchService);
  });

  it('sends enabled email, push, and toast channels to each recipient', async () => {
    const sendEmail = jest.fn().mockResolvedValue(undefined);

    await service.dispatch({
      category: NotificationCategory.MAINTENANCE_REQUESTS,
      recipients: [recipient],
      title: 'Maintenance requested',
      body: 'Laser cutter needs help',
      url: '/resources/4/maintenance',
      sendEmail,
    });

    expect(sendEmail).toHaveBeenCalledWith(recipient, 'en');
    expect(push.sendToUser).toHaveBeenCalledWith(2, {
      title: 'Maintenance requested',
      body: 'Laser cutter needs help',
      url: '/resources/4/maintenance',
      tag: 'maintenance_requests',
    });
    expect(live.emitToUser).toHaveBeenCalledWith(2, {
      category: NotificationCategory.MAINTENANCE_REQUESTS,
      title: 'Maintenance requested',
      body: 'Laser cutter needs help',
      url: '/resources/4/maintenance',
      severity: 'info',
    });
  });

  it('loads a user known only by id and addresses the texts and the email to that recipient', async () => {
    const stored = { id: 7, username: 'ada', email: 'ada@example.com', locale: 'de' };
    directory.findById.mockResolvedValue(stored);
    const sendEmail = jest.fn().mockResolvedValue(undefined);
    const title = jest.fn((r: NotificationRecipient) => `title:${r.locale}`);

    await service.dispatchToUser(7, {
      category: NotificationCategory.ACCESS_CHANGES,
      title,
      body: 'body',
      sendEmail,
    });

    expect(directory.findById).toHaveBeenCalledWith(7);
    expect(title).toHaveBeenCalledWith(expect.objectContaining({ id: 7, locale: 'de' }));
    expect(sendEmail).toHaveBeenCalledWith(stored, 'de');
    expect(push.sendToUser).toHaveBeenCalledWith(7, expect.objectContaining({ title: 'title:de' }));
  });

  it('notifies nobody when the user known by id no longer exists', async () => {
    await service.dispatchToUser(8, { category: NotificationCategory.ACCESS_CHANGES, title: 't', body: 'b' });

    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(live.emitToUser).not.toHaveBeenCalled();
  });

  it('respects per-channel preferences for plugin categories', async () => {
    const sendEmail = jest.fn().mockResolvedValue(undefined);
    preferences.isChannelEnabled.mockImplementation(
      async (_userId: number, _category: string, channel: NotificationChannel) => channel === NotificationChannel.TOAST,
    );

    await service.dispatch({
      category: 'plugin.booking.reminder',
      recipients: [recipient],
      title: 'Soon',
      body: 'Your slot starts soon',
      sendEmail,
    });

    expect(preferences.isChannelEnabled).toHaveBeenCalledWith(2, 'plugin.booking.reminder', NotificationChannel.PUSH);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(live.emitToUser).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ category: 'plugin.booking.reminder', title: 'Soon' }),
    );
  });

  it('uses the system default for notification text without changing recipient preferences', async () => {
    settings.resolveLanguage.mockImplementation(async (locale) => locale?.trim() || 'de');
    const guest = { id: 3, email: 'guest@example.com' } as NotificationRecipient;
    const t = createTranslator({ en: { title: 'Session ended' }, de: { title: 'Sitzung beendet' } });
    await service.dispatch({
      category: NotificationCategory.RESOURCE_SESSION_ENDED,
      recipients: [guest, recipient],
      title: (user) => t(user.locale, 'title'),
      body: '',
    });
    expect(push.sendToUser).toHaveBeenCalledWith(3, expect.objectContaining({ title: 'Sitzung beendet' }));
    expect(push.sendToUser).toHaveBeenCalledWith(2, expect.objectContaining({ title: 'Session ended' }));
    expect(guest.locale).toBeUndefined();
  });

  it('uses the system fallback for unsupported locales while preserving the email recipient', async () => {
    const fallback = Object.assign(Object.create(SettingsService.prototype), {
      getDefaultLanguage: async () => 'de',
    });
    settings.resolveLanguage.mockImplementation((locale) => fallback.resolveLanguage(locale));
    const unsupported = { id: 3, locale: 'fr', email: 'guest@example.com' } as NotificationRecipient;
    const sendEmail = jest.fn().mockResolvedValue(undefined);
    const t = createTranslator({ en: { title: 'Session ended' }, de: { title: 'Sitzung beendet' } });
    await service.dispatch({
      category: NotificationCategory.RESOURCE_SESSION_ENDED,
      recipients: [unsupported, recipient],
      title: (user) => t(user.locale, 'title'),
      body: '',
      sendEmail,
    });
    expect(push.sendToUser).toHaveBeenCalledWith(3, expect.objectContaining({ title: 'Sitzung beendet' }));
    expect(push.sendToUser).toHaveBeenCalledWith(2, expect.objectContaining({ title: 'Session ended' }));
    expect(sendEmail).toHaveBeenCalledWith(unsupported, 'de');
    expect(unsupported.locale).toBe('fr');
  });

  it('skips disabled channels without affecting enabled channels', async () => {
    preferences.isChannelEnabled.mockImplementation(async (_userId, _category, channel) => {
      return channel !== NotificationChannel.PUSH;
    });
    const sendEmail = jest.fn().mockResolvedValue(undefined);

    await service.dispatch({
      category: NotificationCategory.PROJECT_INVITATIONS,
      recipients: [recipient],
      title: 'Project invite',
      body: 'You were invited',
      sendEmail,
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(live.emitToUser).toHaveBeenCalledTimes(1);
  });

  it('only checks and sends requested channels when a channel subset is provided', async () => {
    await service.dispatch({
      category: NotificationCategory.MESSAGES,
      recipients: [recipient],
      channels: [NotificationChannel.TOAST],
      title: 'alice',
      body: 'Hello there',
      url: '/messages?conversation=10',
    });

    expect(preferences.isChannelEnabled).toHaveBeenCalledWith(
      2,
      NotificationCategory.MESSAGES,
      NotificationChannel.TOAST,
    );
    expect(preferences.isChannelEnabled).not.toHaveBeenCalledWith(
      2,
      NotificationCategory.MESSAGES,
      NotificationChannel.EMAIL,
    );
    expect(preferences.isChannelEnabled).not.toHaveBeenCalledWith(
      2,
      NotificationCategory.MESSAGES,
      NotificationChannel.PUSH,
    );
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(live.emitToUser).toHaveBeenCalledWith(2, {
      category: NotificationCategory.MESSAGES,
      title: 'alice',
      body: 'Hello there',
      url: '/messages?conversation=10',
      severity: 'info',
    });
  });

  it('does not call access-change email callback when the email channel is disabled', async () => {
    preferences.isChannelEnabled.mockImplementation(async (_userId, _category, channel) => {
      return channel !== NotificationChannel.EMAIL;
    });
    const sendEmail = jest.fn().mockResolvedValue(undefined);

    await service.dispatch({
      category: NotificationCategory.ACCESS_CHANGES,
      recipients: [recipient],
      title: 'Your access changed',
      body: 'Your resource access changed.',
      sendEmail,
    });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(push.sendToUser).toHaveBeenCalledTimes(1);
    expect(live.emitToUser).toHaveBeenCalledTimes(1);
  });

  it('maps access-change template dispatches to the email service', async () => {
    await service.sendEmailTemplate(recipient, NotificationCategory.ACCESS_CHANGES, {
      accessChange: {
        title: 'Your resource access changed',
        body: 'You were made an introducer for resource #7.',
        url: '/resources/7',
      },
    });

    expect(email.sendAccessChangeEmail).toHaveBeenCalledWith(recipient, {
      title: 'Your resource access changed',
      body: 'You were made an introducer for resource #7.',
      url: '/resources/7',
    });
  });

  it('excludes the actor from recipients', async () => {
    await service.dispatch({
      category: NotificationCategory.RESOURCE_USAGE_NOTES,
      recipients: [recipient],
      actorId: 2,
      title: 'Note added',
      body: 'A note was added',
    });

    expect(preferences.isChannelEnabled).not.toHaveBeenCalled();
    expect(push.sendToUser).not.toHaveBeenCalled();
    expect(live.emitToUser).not.toHaveBeenCalled();
  });

  it('continues other channels when one channel rejects', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const sendEmail = jest.fn().mockRejectedValue(new Error('SMTP down'));

    await service.dispatch({
      category: NotificationCategory.RESOURCE_HEALTH,
      recipients: [recipient],
      title: 'Health changed',
      body: 'Resource is degraded',
      sendEmail,
    });

    expect(push.sendToUser).toHaveBeenCalledTimes(1);
    expect(live.emitToUser).toHaveBeenCalledTimes(1);
  });

  it('maps resource takeover email templates to the email service', async () => {
    await service.sendEmailTemplate(recipient, NotificationCategory.RESOURCE_TAKEOVER, {
      resource: { id: 4, name: 'Laser cutter' },
      takeover: { actorName: 'alice' },
    });

    expect(email.sendResourceTakeoverEmail).toHaveBeenCalledWith(
      recipient,
      { id: 4, name: 'Laser cutter' },
      { actorName: 'alice' },
    );
  });

  it('sends resource takeover email when email channel is enabled', async () => {
    const sendEmail = jest.fn().mockResolvedValue(undefined);

    await service.dispatch({
      category: NotificationCategory.RESOURCE_TAKEOVER,
      recipients: [recipient],
      title: 'Laser cutter was taken over',
      body: 'alice took over your active resource session.',
      sendEmail,
    });

    expect(sendEmail).toHaveBeenCalledWith(recipient, 'en');
  });

  it('does not send resource takeover email when email channel is disabled', async () => {
    preferences.isChannelEnabled.mockImplementation(async (_userId, _category, channel) => {
      return channel !== NotificationChannel.EMAIL;
    });
    const sendEmail = jest.fn().mockResolvedValue(undefined);

    await service.dispatch({
      category: NotificationCategory.RESOURCE_TAKEOVER,
      recipients: [recipient],
      title: 'Laser cutter was taken over',
      body: 'alice took over your active resource session.',
      sendEmail,
    });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(push.sendToUser).toHaveBeenCalledTimes(1);
    expect(live.emitToUser).toHaveBeenCalledTimes(1);
  });

  it('routes resource session ended email templates', async () => {
    await service.sendEmailTemplate(recipient, NotificationCategory.RESOURCE_SESSION_ENDED, {
      resource: { id: 4, name: 'Laser cutter' },
      session: { id: 10, endedAt: new Date('2026-01-01T12:00:00.000Z'), endedBy: 'alice' },
    });

    expect(email.sendResourceSessionEndedEmail).toHaveBeenCalledWith(
      recipient,
      { id: 4, name: 'Laser cutter' },
      { id: 10, endedAt: new Date('2026-01-01T12:00:00.000Z'), endedBy: 'alice' },
    );
  });

  describe('sendSecurityNotice', () => {
    it('sends the email and the push whatever the notification preferences say', async () => {
      preferences.isChannelEnabled.mockResolvedValue(false);

      await service.sendSecurityNotice(recipient, { title: 'Notice', body: 'Body', url: '/account' });

      expect(securityEmail.send).toHaveBeenCalledWith(recipient, { subject: 'Notice', body: 'Body', url: '/account' });
      expect(push.sendToUser).toHaveBeenCalledWith(
        recipient.id,
        expect.objectContaining({ title: 'Notice', body: 'Body', url: '/account' }),
      );
    });

    it('still sends the push when the email fails', async () => {
      securityEmail.send.mockRejectedValue(new Error('smtp down'));

      await expect(service.sendSecurityNotice(recipient, { title: 'Notice', body: 'Body' })).resolves.toBeUndefined();

      expect(push.sendToUser).toHaveBeenCalledTimes(1);
    });

    it('still sends the email when the push fails', async () => {
      push.sendToUser.mockRejectedValue(new Error('push down'));

      await expect(service.sendSecurityNotice(recipient, { title: 'Notice', body: 'Body' })).resolves.toBeUndefined();

      expect(securityEmail.send).toHaveBeenCalledTimes(1);
    });
  });

  describe('notification centre (ATT-1164)', () => {
    it('stores one entry per recipient but the actor, in their language, even with every channel switched off', async () => {
      preferences.isChannelEnabled.mockResolvedValue(false);
      const other = { locale: 'de', id: 3, email: 'other@example.com' } as NotificationRecipient;

      await service.dispatch({
        category: NotificationCategory.MESSAGES,
        recipients: [recipient, other, { id: 9, locale: 'en' } as NotificationRecipient],
        actorId: 9,
        title: (r) => (r.locale === 'de' ? 'Neue Nachricht' : 'New message'),
        body: 'Hi',
        url: '/messages/1',
      });

      expect(centre.record).toHaveBeenCalledWith([
        { userId: 2, category: 'messages', title: 'New message', body: 'Hi', url: '/messages/1', severity: 'info' },
        { userId: 3, category: 'messages', title: 'Neue Nachricht', body: 'Hi', url: '/messages/1', severity: 'info' },
      ]);
      expect(push.sendToUser).not.toHaveBeenCalled();
      expect(live.emitToUser).not.toHaveBeenCalled();
    });

    it('stores nothing when the dispatch only adds channels to a notification already stored', async () => {
      await service.dispatch({
        category: NotificationCategory.MESSAGES,
        recipients: [recipient],
        channels: [NotificationChannel.EMAIL, NotificationChannel.PUSH],
        title: 'alice',
        body: 'Hi',
        recordInCentre: false,
      });

      expect(centre.record).not.toHaveBeenCalled();
      expect(centre.recordAlert).not.toHaveBeenCalled();
    });

    it('keeps one entry per recipient for a system alert instead of adding one per dispatch', async () => {
      await service.dispatch({
        category: NotificationCategory.SYSTEM_ALERTS,
        recipients: [recipient],
        title: 'SSO failing',
        body: 'Check it',
        severity: 'critical',
        alertKey: 'sso.oidc.resync_failed:provider:1',
        dedupeKey: 'sso.oidc.resync_failed:provider:1',
      });

      expect(centre.record).not.toHaveBeenCalled();
      expect(centre.recordAlert).toHaveBeenCalledWith('sso.oidc.resync_failed:provider:1', [
        expect.objectContaining({ userId: 2, category: 'system_alerts', severity: 'critical' }),
      ]);
      expect(live.emitToUser).toHaveBeenCalledWith(2, expect.objectContaining({ severity: 'critical' }));
      expect(push.sendToUser).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ tag: 'sso.oidc.resync_failed:provider:1' }),
      );
    });

    it('stores a security notice in the centre too', async () => {
      await service.sendSecurityNotice(recipient, { title: 'Sign-in reset', body: 'Your 2FA was reset' });

      expect(centre.record).toHaveBeenCalledWith([
        expect.objectContaining({
          userId: 2,
          category: 'account_security',
          title: 'Sign-in reset',
          severity: 'warning',
        }),
      ]);
    });
  });
});
