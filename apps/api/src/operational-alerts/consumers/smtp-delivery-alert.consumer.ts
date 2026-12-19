import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SmtpDeliveryOutcomeEvent, SmtpSettingsChangedEvent } from '../../email/smtp-delivery-outcome.event';
import { OperationalAlertService } from '../operational-alert.service';

export const SMTP_ALERT_KEY = 'email.smtp.delivery_failed';
/** After a resolve, further successful sends skip the database this long, unless this instance reported since. */
const RESOLVED_QUIET_MS = 60_000;

/**
 * SMTP delivery (ATT-1164): repeated failures to reach or use the SMTP server raise an alert to
 * `system.settings.manage` holders, without email (it could not be delivered). A refused recipient does not count.
 * Any successful send, or saving the SMTP settings, clears it. Emails of system alerts never count either way.
 */
@Injectable()
export class SmtpDeliveryAlertConsumer {
  private quietUntil = 0;
  /** Overridable in tests. */
  now: () => number = () => Date.now();

  constructor(private readonly alerts: OperationalAlertService) {}

  @OnEvent(SmtpDeliveryOutcomeEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onDelivery(event: SmtpDeliveryOutcomeEvent): Promise<void> {
    if (event.ok) {
      if (this.now() < this.quietUntil) return;
      await this.resolve();
      return;
    }
    this.quietUntil = 0;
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
    await this.resolve();
  }

  private async resolve(): Promise<void> {
    this.quietUntil = this.now() + RESOLVED_QUIET_MS;
    await this.alerts.resolve(SMTP_ALERT_KEY);
  }
}
