/** Why a mail server could not be used: the stable `code` of a 400 answer when a check mail could not be sent. */
export enum SmtpFailureCode {
  HostNotFound = 'SMTP_HOST_NOT_FOUND',
  ConnectionRefused = 'SMTP_CONNECTION_REFUSED',
  Timeout = 'SMTP_TIMEOUT',
  Tls = 'SMTP_TLS_FAILED',
  LoginRefused = 'SMTP_LOGIN_REFUSED',
  SenderRefused = 'SMTP_SENDER_REFUSED',
  RecipientRefused = 'SMTP_RECIPIENT_REFUSED',
  Other = 'SMTP_FAILED',
}

/** Whether `code` is one of the {@link SmtpFailureCode}s. */
export function isSmtpFailureCode(code: unknown): code is SmtpFailureCode {
  return Object.values(SmtpFailureCode).includes(code as SmtpFailureCode);
}
