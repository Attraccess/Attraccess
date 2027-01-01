import { BadRequestException } from '@nestjs/common';

/** Mail is needed but not set up on this server. A type of its own: the visitor who asked did nothing wrong. */
export class MailNotConfiguredException extends BadRequestException {
  constructor() {
    // The frontend translates this key (`api-errors`).
    super('MailNotConfiguredException');
  }
}
