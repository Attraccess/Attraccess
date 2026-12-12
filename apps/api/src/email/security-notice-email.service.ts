import type { NotificationRecipient } from '@attraccess/application-models';
import { EmailTemplateType } from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';
import { EmailService } from './email.service';
import { EMAIL_RECIPIENT_DIRECTORY, type EmailRecipientDirectory } from './email-recipient-directory.port';

/**
 * A security notice about an account (ATT-1471). The sender writes the texts in the recipient's language. It is sent
 * whatever the notification preferences say, and never carries a secret.
 */
@Injectable()
export class SecurityNoticeEmailService {
  constructor(
    private readonly emailService: EmailService,
    @Inject(EMAIL_RECIPIENT_DIRECTORY) private readonly recipients: EmailRecipientDirectory,
  ) {}

  async send(recipient: NotificationRecipient, notice: { subject: string; body: string; url?: string }) {
    const resolved = recipient?.email ? recipient : await this.recipients.findById(recipient.id);
    if (!resolved?.email) return;
    const base = await this.emailService.getBaseContext(resolved);
    const url = notice.url ? new URL(notice.url, base.host.frontend).toString() : undefined;
    await this.emailService.sendEmail(resolved, EmailTemplateType.SECURITY_NOTICE, {
      ...base,
      notice: { subject: notice.subject, body: notice.body, url },
    });
  }
}
