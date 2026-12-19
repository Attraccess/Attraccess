import { SmtpDeliveryOutcomeEvent } from '../../email/smtp-delivery-outcome.event';
import type { OperationalAlertService } from '../operational-alert.service';
import { SMTP_ALERT_KEY, SmtpDeliveryAlertConsumer } from './smtp-delivery-alert.consumer';

describe('SmtpDeliveryAlertConsumer', () => {
  const alerts = { report: jest.fn(), resolve: jest.fn() };
  let consumer: SmtpDeliveryAlertConsumer;
  let now: number;

  beforeEach(() => {
    jest.clearAllMocks();
    consumer = new SmtpDeliveryAlertConsumer(alerts as unknown as OperationalAlertService);
    now = 1_000_000;
    consumer.now = () => now;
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

  it('resolves on a successful send, then skips the database for a minute unless it failed again', async () => {
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(true));
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(true));
    expect(alerts.resolve).toHaveBeenCalledTimes(1);

    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(false, 'ECONNREFUSED'));
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(true));
    expect(alerts.resolve).toHaveBeenCalledTimes(2);

    now += 61_000;
    await consumer.onDelivery(new SmtpDeliveryOutcomeEvent(true));
    expect(alerts.resolve).toHaveBeenCalledTimes(3);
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
