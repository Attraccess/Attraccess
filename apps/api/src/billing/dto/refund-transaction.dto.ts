import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_BILLING_AMOUNT } from '../billing-amount';

export class RefundTransactionDto {
  @ApiProperty({
    description: 'The amount to refund, in currency minor units',
    type: 'integer',
    example: 100,
    minimum: 1,
    maximum: MAX_BILLING_AMOUNT,
  })
  @IsInt()
  @Min(1)
  @Max(MAX_BILLING_AMOUNT)
  amount!: number;
}
