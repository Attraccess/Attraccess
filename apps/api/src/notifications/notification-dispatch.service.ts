import { Inject, Injectable, Logger } from '@nestjs/common';
import { NotificationRecipient, ResourceHealthStatus } from '@attraccess/application-models';
import { PushService } from '../push/push.service';
import { EmailService } from '../email/email.service';
import { SecurityNoticeEmailService } from '../email/security-notice-email.service';
import { SessionEndingSoonEmailService } from '../email/session-ending-soon-email.service';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationLiveService } from './notification-live.service';
import {
  AnyNotificationCategory,
  NotificationCategory,
  NotificationChannel,
  type NotificationSeverity,
} from './notification-types';
import { NotificationCentreService } from './centre/notification-centre.service';
import type { NewUserNotification } from './centre/user-notification-store.port';
import { SettingsService } from '../settings/settings.service';
import { EMAIL_RECIPIENT_DIRECTORY, type EmailRecipientDirectory } from '../email/email-recipient-directory.port';

export interface NotificationDispatchRequest {
  category: AnyNotificationCategory;
  recipients: NotificationRecipient[];
  channels?: NotificationChannel[];
  /** Static string, or a per-recipient resolver for locale-specific strings. */
  title: string | ((recipient: NotificationRecipient) => string);
  body: string | ((recipient: NotificationRecipient) => string);
  url?: string;
  actorId?: number;
  severity?: NotificationSeverity;
  dedupeKey?: string;
  /**
   * Set for a system alert (ATT-1164): each recipient keeps one centre entry for the alert, which this dispatch
   * creates or refreshes, instead of a new entry per dispatch.
   */
  alertKey?: string;
  /**
   * `false` when this dispatch only adds channels to a notification an earlier dispatch already stored in the
   * centre (a message's email and push for offline recipients after its toast), so it is not stored twice.
   */
  recordInCentre?: boolean;
  /** Keep the original recipient locale for custom catalogs; use language for code-defined translations. */
  sendEmail?: (recipient: NotificationRecipient, language: 'en' | 'de') => Promise<void>;
}

/** One recipient's texts, in their language. */
interface PreparedNotification {
  recipient: NotificationRecipient;
  language: 'en' | 'de';
  title: string;
  body: string;
}

@Injectable()
export class NotificationDispatchService {
  private readonly logger = new Logger(NotificationDispatchService.name);

  constructor(
    private readonly preferences: NotificationPreferenceService,
    private readonly pushService: PushService,
    private readonly liveService: NotificationLiveService,
    private readonly emailService: EmailService,
    private readonly endingSoonEmail: SessionEndingSoonEmailService,
    private readonly securityNoticeEmail: SecurityNoticeEmailService,
    private readonly settingsService: SettingsService,
    @Inject(EMAIL_RECIPIENT_DIRECTORY) private readonly recipientDirectory: EmailRecipientDirectory,
    private readonly centre: NotificationCentreService,
  ) {}

  /**
   * Dispatches to a user the caller knows only by id. The recipient is loaded first, so the texts use
   * the user's language and the email has an address; a user that no longer exists gets nothing.
   */
  public async dispatchToUser(userId: number, request: Omit<NotificationDispatchRequest, 'recipients'>): Promise<void> {
    const recipient = await this.recipientDirectory.findById(userId);
    if (!recipient) return;
    await this.dispatch({ ...request, recipients: [recipient] });
  }

  /**
   * Sends to every recipient but the actor, on the channels their preferences allow, and stores one notification
   * centre entry per recipient whatever those preferences say (ATT-1164).
   */
  public async dispatch(request: NotificationDispatchRequest): Promise<void> {
    const prepared = await Promise.all(
      request.recipients
        .filter((recipient) => recipient.id !== request.actorId)
        .map((recipient) => this.prepare(request, recipient)),
    );
    const entries: NewUserNotification[] = prepared.map(({ recipient, title, body }) => ({
      userId: recipient.id,
      category: request.category,
      title,
      body,
      url: request.url ?? null,
      severity: request.severity ?? 'info',
    }));
    if (request.alertKey) await this.centre.recordAlert(request.alertKey, entries);
    else if (request.recordInCentre !== false) await this.centre.record(entries);
    await Promise.all(prepared.map((item) => this.deliver(request, item)));
  }

  private async prepare(
    request: NotificationDispatchRequest,
    recipient: NotificationRecipient,
  ): Promise<PreparedNotification> {
    const language = await this.settingsService.resolveLanguage(recipient.locale);
    const textRecipient: NotificationRecipient = Object.assign(
      Object.create(Object.getPrototypeOf(recipient)),
      recipient,
      {
        locale: language,
      },
    );
    const title = typeof request.title === 'function' ? request.title(textRecipient) : request.title;
    const body = typeof request.body === 'function' ? request.body(textRecipient) : request.body;
    return { recipient, language, title, body };
  }

  private async deliver(
    request: NotificationDispatchRequest,
    { recipient, language, title, body }: PreparedNotification,
  ): Promise<void> {
    const channels = request.channels ?? [
      NotificationChannel.EMAIL,
      NotificationChannel.PUSH,
      NotificationChannel.TOAST,
    ];
    const [emailEnabled, pushEnabled, toastEnabled] = await Promise.all([
      channels.includes(NotificationChannel.EMAIL)
        ? this.preferences.isChannelEnabled(recipient.id, request.category, NotificationChannel.EMAIL)
        : Promise.resolve(false),
      channels.includes(NotificationChannel.PUSH)
        ? this.preferences.isChannelEnabled(recipient.id, request.category, NotificationChannel.PUSH)
        : Promise.resolve(false),
      channels.includes(NotificationChannel.TOAST)
        ? this.preferences.isChannelEnabled(recipient.id, request.category, NotificationChannel.TOAST)
        : Promise.resolve(false),
    ]);

    await Promise.all([
      emailEnabled && request.sendEmail ? this.tryEmail(request, recipient, language) : Promise.resolve(),
      pushEnabled ? this.tryPush(request, recipient, title, body) : Promise.resolve(),
      toastEnabled ? this.tryToast(request, recipient, title, body) : Promise.resolve(),
    ]);
  }

  private async tryEmail(
    request: NotificationDispatchRequest,
    recipient: NotificationRecipient,
    language: 'en' | 'de',
  ): Promise<void> {
    try {
      await request.sendEmail?.(recipient, language);
    } catch (error) {
      this.logger.error(
        `Failed to send ${request.category} email to user ${recipient.id}: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  private async tryPush(
    request: NotificationDispatchRequest,
    recipient: NotificationRecipient,
    title: string,
    body: string,
  ): Promise<void> {
    await this.pushService.sendToUser(recipient.id, {
      title,
      body,
      url: request.url,
      tag: request.dedupeKey ?? request.category,
    });
  }

  private async tryToast(
    request: NotificationDispatchRequest,
    recipient: NotificationRecipient,
    title: string,
    body: string,
  ): Promise<void> {
    if (!this.liveService.isUserPresent(recipient.id)) {
      return;
    }
    this.liveService.emitToUser(recipient.id, {
      category: request.category,
      title,
      body,
      url: request.url,
      severity: request.severity ?? 'info',
    });
  }

  /**
   * Tells a user about a security event on their own account (ATT-1471): an email and a push to their devices,
   * whatever their notification preferences say, and an entry in their notification centre. A failed channel is
   * logged and does not stop the other.
   */
  public async sendSecurityNotice(
    recipient: NotificationRecipient,
    notice: { title: string; body: string; url?: string; dedupeKey?: string },
  ): Promise<void> {
    await this.centre.record([
      {
        userId: recipient.id,
        category: NotificationCategory.ACCOUNT_SECURITY,
        title: notice.title,
        body: notice.body,
        url: notice.url ?? null,
        severity: 'warning',
      },
    ]);
    await Promise.all([
      this.securityNoticeEmail
        .send(recipient, { subject: notice.title, body: notice.body, url: notice.url })
        .catch((error: Error) =>
          this.logger.error(`Failed to send a security notice email to user ${recipient.id}: ${error.message}`),
        ),
      this.pushService
        .sendToUser(recipient.id, {
          title: notice.title,
          body: notice.body,
          url: notice.url,
          tag: notice.dedupeKey ?? NotificationCategory.ACCOUNT_SECURITY,
        })
        .catch((error: Error) =>
          this.logger.error(`Failed to send a security notice push to user ${recipient.id}: ${error.message}`),
        ),
    ]);
  }

  public async sendEmailTemplate(
    recipient: NotificationRecipient,
    category: NotificationCategory,
    context: Record<string, unknown>,
  ): Promise<void> {
    if (category === NotificationCategory.MAINTENANCE_REQUESTS) {
      await this.emailService.sendMaintenanceRequestedEmail(
        recipient,
        context.resource as { id: number; name: string },
        context.request as { id: number; reason: string; requestedBy: string },
      );
      return;
    }

    if (category === NotificationCategory.RESOURCE_USAGE_NOTES) {
      await this.emailService.sendResourceUsageNoteEmail(
        recipient,
        context.resource as { id: number; name: string },
        context.note as { content: string; phase: 'start' | 'end'; authorName: string },
      );
      return;
    }

    if (category === NotificationCategory.RESOURCE_HEALTH) {
      await this.emailService.sendResourceHealthChangedEmail(
        recipient,
        context.resource as { id: number; name: string },
        context.health as {
          status: ResourceHealthStatus;
          previousStatus: ResourceHealthStatus | null;
          reason: string | null;
          identifier: string;
        },
      );
      return;
    }

    if (category === NotificationCategory.RESOURCE_TAKEOVER) {
      await this.emailService.sendResourceTakeoverEmail(
        recipient,
        context.resource as { id: number; name: string },
        context.takeover as { actorName: string },
      );
      return;
    }

    if (category === NotificationCategory.MESSAGES) {
      await this.emailService.sendNewMessageEmail(
        recipient,
        context.message as { conversationId: number; senderName: string; preview: string },
      );
      return;
    }

    if (category === NotificationCategory.ACCESS_CHANGES) {
      await this.emailService.sendAccessChangeEmail(
        recipient,
        context.accessChange as { title: string; body: string; url?: string },
      );
    }

    if (category === NotificationCategory.RESOURCE_SESSION_ENDING_SOON) {
      await this.endingSoonEmail.send(
        recipient,
        context.resource as { id: number; name: string },
        context.session as { id: number; endsAt: Date | string; minutesLeft: number },
      );
    }

    if (category === NotificationCategory.RESOURCE_SESSION_ENDED) {
      await this.emailService.sendResourceSessionEndedEmail(
        recipient,
        context.resource as { id: number; name: string },
        context.session as { id: number; endedAt: Date | string | null; endedBy: string },
      );
    }
  }
}
