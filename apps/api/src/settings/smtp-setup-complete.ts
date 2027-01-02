import { SmtpServiceType, type SmtpSettingsDto } from './dto/smtp-settings.dto';

/** Whether the email step of the first-time setup is done: everything needed to send an email is stored. */
export function isSmtpSetupComplete(smtp: SmtpSettingsDto): boolean {
  return (
    !!smtp.from?.trim() &&
    (!smtp.passConfigured || !!smtp.user?.trim()) &&
    (smtp.service === SmtpServiceType.Outlook365 ||
      (smtp.service === SmtpServiceType.SMTP && !!smtp.host?.trim() && !!smtp.port))
  );
}
