import { BadRequestException } from '@nestjs/common';

export class BillingTransactionNotCompletedException extends BadRequestException {
  public constructor() {
    super('BILLING_TRANSACTION_NOT_COMPLETED');
  }
}
