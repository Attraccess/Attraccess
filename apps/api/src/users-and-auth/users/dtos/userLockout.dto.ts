import { ApiProperty } from '@nestjs/swagger';

export class UserLockoutDto {
  @ApiProperty({
    description: 'When the lock after too many wrong passwords ends, or null when the account is not locked',
    type: String,
    format: 'date-time',
    nullable: true,
  })
  lockedUntil: Date | null;
}
