import { Inject, Injectable, Logger } from '@nestjs/common';
import type { NotificationRecipient } from '@attraccess/application-models';
import { formatUserDisplayName } from '@attraccess/shared';
import { createTranslator } from '../../../i18n/translate';
import { NotificationDispatchService } from '../../../notifications/notification-dispatch.service';
import { NotificationCategory } from '../../../notifications/notification-types';
import { SecurityNoticeEmailService } from '../../../email/security-notice-email.service';
import { EMAIL_RECIPIENT_DIRECTORY, type EmailRecipientDirectory } from '../../../email/email-recipient-directory.port';
import { SettingsService } from '../../../settings/settings.service';
import { emailDateTimeFormatter } from '../../../email/email-date-time';
import { stackWithoutAddress } from '../../users/background-mail-requests';
import * as de from './recovery-notices.de.json';
import * as en from './recovery-notices.en.json';
import type { RecoveryMethod } from './two-factor-recovery-store.port';

const t = createTranslator({ en, de });

/** Who did it, as the notice names them. Null for the server CLI. */
export interface RecoveryActor {
  id: number;
  displayName: string;
}

/**
 * The notices of the two-factor recovery (ATT-1471). No text here ever carries a code: the admin code leaves the
 * server only in the response to the request that issued it.
 */
@Injectable()
export class RecoveryNoticesService {
  private readonly logger = new Logger(RecoveryNoticesService.name);

  constructor(
    private readonly dispatch: NotificationDispatchService,
    private readonly securityNoticeEmail: SecurityNoticeEmailService,
    private readonly settingsService: SettingsService,
    @Inject(EMAIL_RECIPIENT_DIRECTORY) private readonly directory: EmailRecipientDirectory,
  ) {}

  private async language(recipient: NotificationRecipient): Promise<string> {
    return this.settingsService.resolveLanguage(recipient.locale);
  }

  private formatDate(date: Date, language: string, recipient: NotificationRecipient): string {
    return emailDateTimeFormatter(language, recipient.dateTimeLocale)(date) ?? '';
  }

  /** The user's own notice at issuance (or, for a CLI code, at redemption): email and push, whatever the preferences. */
  async userWasReset(userId: number, admin: RecoveryActor | null, at: Date): Promise<void> {
    const user = await this.directory.findById(userId);
    if (!user) return;
    const language = await this.language(user);
    const date = this.formatDate(at, language, user);
    await this.dispatch.sendSecurityNotice(user, {
      title: t(language, 'userResetTitle'),
      body: admin
        ? t(language, 'userResetBody', { admin: admin.displayName, date })
        : t(language, 'userResetServerBody', { date }),
      dedupeKey: `two-factor-reset-${user.id}`,
    });
  }

  async recoveryCodeUsed(userId: number, remaining: number): Promise<void> {
    const user = await this.directory.findById(userId);
    if (!user) return;
    const language = await this.language(user);
    await this.dispatch.sendSecurityNotice(user, {
      title: t(language, 'codeUsedTitle'),
      body: t(language, 'codeUsedBody', { remaining }),
      dedupeKey: `two-factor-code-used-${user.id}`,
    });
  }

  async recoveryCompleted(userId: number): Promise<void> {
    const user = await this.directory.findById(userId);
    if (!user) return;
    const language = await this.language(user);
    await this.dispatch.sendSecurityNotice(user, {
      title: t(language, 'recoveryCompletedTitle'),
      body: t(language, 'recoveryCompletedBody'),
      dedupeKey: `two-factor-recovery-completed-${user.id}`,
    });
  }

  /** The email a blocked password reset sends instead of the reset link. */
  async passwordResetBlocked(user: NotificationRecipient, until: Date): Promise<void> {
    const language = await this.language(user);
    try {
      await this.securityNoticeEmail.send(user, {
        subject: t(language, 'resetBlockedTitle'),
        body: t(language, 'resetBlockedBody', { date: this.formatDate(until, language, user) }),
      });
    } catch (error) {
      this.logger.error(
        `Failed to send the blocked password reset notice to user ${user.id}`,
        stackWithoutAddress(error, user.email),
      );
    }
  }

  /** Tells the other holders of the permission (not the actor) through the notification system. */
  async tellAdmins(
    kind: 'reset' | 'approval-needed',
    recipientIds: number[],
    actor: RecoveryActor,
    target: { id: number; username: string; firstName?: string | null; lastName?: string | null },
    method: RecoveryMethod,
  ): Promise<void> {
    const recipients = (await Promise.all(recipientIds.map((id) => this.directory.findById(id)))).filter(
      (recipient): recipient is NotificationRecipient => !!recipient,
    );
    if (recipients.length === 0) return;
    const targetName = formatUserDisplayName(target);
    const text = (recipient: NotificationRecipient, key: string, extra: Record<string, string> = {}) =>
      t(recipient.locale, key, { admin: actor.displayName, user: targetName, ...extra });
    const securityEmail = (recipient: NotificationRecipient, language: 'en' | 'de') =>
      this.securityNoticeEmail.send(recipient, {
        subject: t(language, kind === 'reset' ? 'adminResetTitle' : 'approvalNeededTitle'),
        body: t(language, kind === 'reset' ? 'adminResetBody' : 'approvalNeededBody', {
          admin: actor.displayName,
          user: targetName,
          method: t(language, `method_${method}`),
        }),
        url: `/users/${target.id}`,
      });
    await this.dispatch.dispatch({
      category: NotificationCategory.ACCOUNT_SECURITY,
      recipients,
      actorId: actor.id,
      title: (recipient) => t(recipient.locale, kind === 'reset' ? 'adminResetTitle' : 'approvalNeededTitle'),
      body: (recipient) =>
        text(recipient, kind === 'reset' ? 'adminResetBody' : 'approvalNeededBody', {
          method: t(recipient.locale, `method_${method}`),
        }),
      url: `/users/${target.id}`,
      severity: 'warning',
      dedupeKey: `two-factor-${kind}-${target.id}`,
      sendEmail: securityEmail,
    });
  }
}
