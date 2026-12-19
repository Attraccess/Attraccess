import { SmtpDeliveryOutcomeEvent } from '../../email/smtp-delivery-outcome.event';
import type { OperationalAlertService } from '../operational-alert.service';
import { SMTP_ALERT_KEY, SmtpDeliveryAlertConsumer } from './smtp-delivery-alert.consumer';

describe('SmtpDeliveryAlertConsumer', () => {
  const alerts = { report: jest.fn(), resolve: jest.fn() };
  let consumer: SmtpDeliveryAlertConsumer;

  beforeEach(() => {
    jest.clearAllMocks();
    consumer = new SmtpDeliveryAlertConsumer(alerts as unknown as OperationalAlertService);
  });

  it('reports a transport failure to system.settings.manage holders, without email, after two failures', async () => {
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(false, 'EAUTH'));

    expect(alerts.report).toHaveBeenCalledWith(
      expect.objectContaining({
        key: SMTP_ALERT_KEY,
        requiredPermission: 'system.settings.manage',
        link: '/settings/email',
        detail: 'EAUTH',
        minOccurrences: 2,
        openAfterMs: 0,
        withoutEmail: true,
      }),
    );
  });

  it('resolves on every successful send, so an alert another instance opened closes on the next send anywhere', async () => {
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(true));
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(true));

    expect(alerts.resolve).toHaveBeenCalledTimes(2);
    expect(alerts.resolve).toHaveBeenCalledWith(SMTP_ALERT_KEY);
  });

  it('resolves when the SMTP settings change', async () => {
    await consumer.onSettingsChanged();

    expect(alerts.resolve).toHaveBeenCalledWith(SMTP_ALERT_KEY);
  });
});

describe('SmtpDeliveryOutcomeEvent.forError', () => {
  it.each(['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ENOTFOUND'])(
    'counts %s as a transport failure',
    (code) => {
      expect(SmtpDeliveryOutcomeEvent.forError(Object.assign(new Error('x'), { code }))).toEqual(
        new SmtpDeliveryOutcomeEvent(false, code),
      );
    },
  );

  it('does not count a refused recipient or message, or a missing configuration', () => {
    expect(SmtpDeliveryOutcomeEvent.forError(Object.assign(new Error('550'), { code: 'EENVELOPE' }))).toBeNull();
    expect(SmtpDeliveryOutcomeEvent.forError(Object.assign(new Error('552'), { code: 'EMESSAGE' }))).toBeNull();
    expect(SmtpDeliveryOutcomeEvent.forError(new Error('SMTP configuration not set'))).toBeNull();
    expect(SmtpDeliveryOutcomeEvent.forError(new Error('Application URL not configured'))).toBeNull();
  });
});
