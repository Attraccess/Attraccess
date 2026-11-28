import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';
import { MAX_BILLING_AMOUNT } from '../../billing-amount';

export class SumupTopUpDto {
  @IsInt()
  @IsNotEmpty()
  @Min(1)
  @Max(MAX_BILLING_AMOUNT)
  @ApiProperty({
    description: 'The amount to top up, in currency minor units',
    type: 'integer',
    example: 100,
    minimum: 1,
    maximum: MAX_BILLING_AMOUNT,
  })
  amount: number;

  @IsString()
  @IsNotEmpty()
  @ApiProperty({ type: String, example: '1234567890' })
  readerId: string;
}
