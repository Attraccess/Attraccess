import { BadRequestException } from '@nestjs/common';

/** Mail is needed but not set up on this server. A type of its own: the visitor who asked did nothing wrong. */
export class MailNotConfiguredException extends BadRequestException {
  constructor() {
    super('SMTP is not configured. Configure email before sending email.');
  }
}
