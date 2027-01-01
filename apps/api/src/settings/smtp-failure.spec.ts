import { SmtpFailureCode } from '@attraccess/application-models';
import { classifySmtpFailure } from './smtp-failure';

const STARTTLS = { port: 587, secure: false };
const error = (fields: object) => Object.assign(new Error('failed'), fields);

describe('classifySmtpFailure', () => {
  it.each([
    [{ code: 'EDNS', originalCode: 'ENOTFOUND' }, SmtpFailureCode.HostNotFound],
    [{ code: 'EDNS' }, SmtpFailureCode.HostNotFound],
    // nodemailer gives a refused connection the same code as a TLS problem.
    [{ code: 'ESOCKET', originalCode: 'ECONNREFUSED' }, SmtpFailureCode.ConnectionRefused],
    [{ code: 'ESOCKET', originalCode: 'EHOSTUNREACH' }, SmtpFailureCode.ConnectionRefused],
    [{ code: 'ECONNECTION' }, SmtpFailureCode.ConnectionRefused],
    [{ code: 'ESOCKET', originalCode: 'ETIMEDOUT' }, SmtpFailureCode.Timeout],
    [{ code: 'ETIMEDOUT' }, SmtpFailureCode.Timeout],
    [{ code: 'EABORT' }, SmtpFailureCode.Timeout],
    [{ code: 'ESOCKET', originalCode: 'ERR_SSL_WRONG_VERSION_NUMBER' }, SmtpFailureCode.Tls],
    [{ code: 'ETLS' }, SmtpFailureCode.Tls],
    [{ code: 'EAUTH', responseCode: 535 }, SmtpFailureCode.LoginRefused],
    [{ code: 'EENVELOPE', responseCode: 530, command: 'MAIL FROM' }, SmtpFailureCode.LoginRefused],
    [{ code: 'EENVELOPE', responseCode: 550, command: 'MAIL FROM' }, SmtpFailureCode.SenderRefused],
    [{ code: 'EENVELOPE', command: 'API' }, SmtpFailureCode.SenderRefused],
    [{ code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO' }, SmtpFailureCode.RecipientRefused],
    [{ code: 'EENVELOPE', responseCode: 554, command: 'DATA' }, SmtpFailureCode.Other],
    [{ code: 'EMESSAGE', responseCode: 554 }, SmtpFailureCode.Other],
    [{}, SmtpFailureCode.Other],
  ])('%o is %s', (fields, expected) => {
    expect(classifySmtpFailure(error(fields), STARTTLS)).toBe(expected);
  });

  it.each(['ETIMEDOUT', 'ECONNECTION'])(
    'takes a server on port 465 that answers nothing for missing TLS (%s)',
    (code) => {
      expect(classifySmtpFailure(error({ code }), { port: 465, secure: false })).toBe(SmtpFailureCode.Tls);
      expect(classifySmtpFailure(error({ code }), { port: 465, secure: true })).not.toBe(SmtpFailureCode.Tls);
    },
  );

  it('survives an error that is not an object', () => {
    expect(classifySmtpFailure(undefined, STARTTLS)).toBe(SmtpFailureCode.Other);
  });
});
