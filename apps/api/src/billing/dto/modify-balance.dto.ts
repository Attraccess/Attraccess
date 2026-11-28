import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_BILLING_AMOUNT } from '../billing-amount';

export class ModifyBalanceDto {
  @ApiProperty({
    description: 'The amount to modify the balance by, in currency minor units (negative for a charge)',
    type: 'integer',
    example: 100,
    minimum: -MAX_BILLING_AMOUNT,
    maximum: MAX_BILLING_AMOUNT,
  })
  @IsInt()
  @Min(-MAX_BILLING_AMOUNT)
  @Max(MAX_BILLING_AMOUNT)
  amount: number;
}
