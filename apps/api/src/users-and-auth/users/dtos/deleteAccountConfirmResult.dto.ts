import { ApiProperty } from '@nestjs/swagger';

export class DeleteAccountConfirmResultDto {
  @ApiProperty({
    description: 'The link had been used before: the account was already deleted and nothing changed.',
    example: false,
  })
  alreadyDeleted: boolean;
}
