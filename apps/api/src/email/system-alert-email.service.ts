import type { NotificationRecipient } from '@attraccess/application-models';
import { EmailTemplateType } from '@attraccess/application-models';
import { Injectable } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import { emailDateTimeFormatter } from './email-date-time';
import { EmailService } from './email.service';

export interface SystemAlertEmail {
  title: string;
  body: string;
  /** Already redacted. */
  detail: string | null;
  /** Relative frontend path of the page that fixes it. */
  link: string | null;
  firstSeenAt: Date;
  occurrenceCount: number;
}

/**
 * The email of a system alert (ATT-1164). The sender writes title and body in the recipient's language. Its outcome
 * never counts towards the SMTP alert.
 */
@Injectable()
export class SystemAlertEmailService {
  constructor(
    private readonly emailService: EmailService,
    private readonly settingsService: SettingsService,
  ) {}

  async send(recipient: NotificationRecipient, alert: SystemAlertEmail): Promise<void> {
    if (!recipient?.email) return;
    const base = await this.emailService.getBaseContext(recipient);
    const formatDateTime = emailDateTimeFormatter(
      await this.settingsService.resolveLanguage(recipient.locale),
      recipient.dateTimeLocale,
    );
    await this.emailService.sendEmail(recipient, EmailTemplateType.SYSTEM_ALERT, {
      ...base,
      alert: {
        title: alert.title,
        body: alert.body,
        detail: alert.detail,
        url: alert.link ? new URL(alert.link, base.host.frontend).toString() : null,
        firstSeen: formatDateTime(alert.firstSeenAt),
        occurrences: alert.occurrenceCount,
      },
    });
  }
}
