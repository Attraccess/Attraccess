import { BadRequestException, HttpStatus } from '@nestjs/common';
import { SmtpFailureCode } from '@attraccess/application-models';

/** What tells the failures of an SMTP connection apart; nodemailer sets these fields on its errors. */
interface SmtpError {
  code?: string;
  /** The code of the system error that nodemailer replaced: a refused connection has the `code` ESOCKET. */
  originalCode?: string;
  responseCode?: number;
  /** The step of the SMTP dialogue, for example `MAIL FROM`. */
  command?: string;
}

/** The connection settings that decide whether a silent server is a TLS problem. Without a port: a known provider. */
interface SmtpConnectionSettings {
  port?: number;
  secure?: boolean;
}

const HOST_NOT_FOUND = new Set(['EDNS', 'ENOTFOUND', 'EAI_AGAIN']);
const TIMED_OUT = new Set(['ETIMEDOUT', 'EABORT']);
const NOT_CONNECTED = new Set(['ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL', 'ECONNECTION']);
const TLS_FAILED = new Set(['ETLS', 'ESOCKET', 'ECONNRESET']);
const LOGIN_REFUSED = new Set(['EAUTH', 'ENOAUTH', 'EOAUTH2']);
/** Sign-in required, mechanism too weak (providers send it when an app password is needed), refused, needs encryption. */
const LOGIN_RESPONSES = new Set([530, 534, 535, 538]);
const IMPLICIT_TLS_PORT = 465;

/** The system code behind a nodemailer error, which says more than the code nodemailer gives it. */
export function smtpErrorCode(error: unknown): string | undefined {
  const { code, originalCode } = (error ?? {}) as SmtpError;
  const known = [HOST_NOT_FOUND, TIMED_OUT, NOT_CONNECTED, TLS_FAILED];
  return originalCode && known.some((codes) => codes.has(originalCode)) ? originalCode : code;
}

export function classifySmtpFailure(error: unknown, connection: SmtpConnectionSettings): SmtpFailureCode {
  const { command, responseCode } = (error ?? {}) as SmtpError;
  const code = smtpErrorCode(error);
  if (!code) return SmtpFailureCode.Other;

  if (LOGIN_REFUSED.has(code) || (responseCode && LOGIN_RESPONSES.has(responseCode))) {
    return SmtpFailureCode.LoginRefused;
  }
  if (code === 'EENVELOPE') {
    // The answer to the message itself, often a spam or policy rule, says nothing about the addresses.
    if (command === 'DATA') return SmtpFailureCode.Other;
    // Without a server answer nodemailer itself refused the address; the recipient was validated before.
    return command === 'RCPT TO' ? SmtpFailureCode.RecipientRefused : SmtpFailureCode.SenderRefused;
  }
  if (HOST_NOT_FOUND.has(code)) return SmtpFailureCode.HostNotFound;
  // A server that expects TLS says nothing, or hangs up, when it is greeted without it.
  const lacksTls = connection.port === IMPLICIT_TLS_PORT && !connection.secure;
  if (TLS_FAILED.has(code) || (lacksTls && (TIMED_OUT.has(code) || code === 'ECONNECTION'))) return SmtpFailureCode.Tls;
  if (TIMED_OUT.has(code)) return SmtpFailureCode.Timeout;
  return NOT_CONNECTED.has(code) ? SmtpFailureCode.ConnectionRefused : SmtpFailureCode.Other;
}

/** A 400 that says with a stable `code` why the mail server could not be used. */
export class SmtpCheckFailedException extends BadRequestException {
  constructor(
    readonly code: SmtpFailureCode,
    message: string,
  ) {
    super({ statusCode: HttpStatus.BAD_REQUEST, error: 'Bad Request', message, code });
  }
}
