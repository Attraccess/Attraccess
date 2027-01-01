import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { MailNotConfiguredException } from './errors/mailNotConfigured.exception';
import { isMailConfigured, mapEmailSendError } from './email-send-error.util';

describe('mapEmailSendError', () => {
  it.each([new Error('SMTP configuration not set'), new BadRequestException('SMTP configuration is incomplete')])(
    'gives the same answer whenever mail is not set up: %s',
    (error) => {
      expect(() => mapEmailSendError(error)).toThrow(MailNotConfiguredException);
    },
  );

  it.each(['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN'])(
    'maps transient transport failure %s to a service-unavailable error',
    (code) => {
      const error = Object.assign(new Error('transport failed'), { code });
      expect(() => mapEmailSendError(error)).toThrow(ServiceUnavailableException);
    },
  );

  it.each(['ECONNREFUSED', 'ENOTFOUND'])(
    'maps a nodemailer socket error wrapping %s to a service-unavailable error',
    (originalCode) => {
      const error = Object.assign(new Error('connect failed'), { code: 'ESOCKET', originalCode });
      expect(() => mapEmailSendError(error)).toThrow(ServiceUnavailableException);
    },
  );

  it('rethrows unrelated errors unchanged', () => {
    const error = new Error('unrelated');
    expect(() => mapEmailSendError(error)).toThrow(error);
  });
});

describe('isMailConfigured', () => {
  const settings = (assertSmtpConfigured: () => Promise<void>) => isMailConfigured({ assertSmtpConfigured } as never);

  it('is true for complete settings', async () => {
    await expect(settings(async () => undefined)).resolves.toBe(true);
  });

  it.each([new Error('SMTP configuration not set'), new BadRequestException('SMTP configuration is incomplete')])(
    'is false when no mail can be sent: %s',
    async (error) => {
      await expect(settings(() => Promise.reject(error))).resolves.toBe(false);
    },
  );

  it('does not take a failure to read the settings for "no"', async () => {
    await expect(settings(() => Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
  });
});
