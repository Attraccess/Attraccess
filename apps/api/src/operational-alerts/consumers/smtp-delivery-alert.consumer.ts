import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SmtpDeliveryOutcomeEvent, SmtpSettingsChangedEvent } from '../../email/smtp-delivery-outcome.event';
import { OperationalAlertService } from '../operational-alert.service';

export const SMTP_ALERT_KEY = 'email.smtp.delivery_failed';

/**
 * SMTP delivery (ATT-1164): repeated failures to reach or use the SMTP server raise an alert to
 * `system.settings.manage` holders, without email (it could not be delivered). A refused recipient does not count.
 * Any successful send, or saving the SMTP settings, clears it. Emails of system alerts never count either way.
 */
@Injectable()
export class SmtpDeliveryAlertConsumer {
  constructor(private readonly alerts: OperationalAlertService) {}

  @OnEvent(SmtpDeliveryOutcomeEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onDelivery(event: SmtpDeliveryOutcomeEvent): Promise<void> {
    // Every success resolves (two indexed statements), so an alert another instance opened is closed by any send.
    if (event.ok) {
      await this.alerts.resolve(SMTP_ALERT_KEY);
      return;
    }
    await this.alerts.report({
      key: SMTP_ALERT_KEY,
      severity: 'critical',
      title: { key: 'email.smtp.delivery_failed.title' },
      body: { key: 'email.smtp.delivery_failed.body' },
      requiredPermission: 'system.settings.manage',
      link: '/settings/email',
      detail: event.code,
      minOccurrences: 2,
      openAfterMs: 0,
      withoutEmail: true,
    });
  }

  @OnEvent(SmtpSettingsChangedEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onSettingsChanged(): Promise<void> {
    await this.alerts.resolve(SMTP_ALERT_KEY);
  }
}
