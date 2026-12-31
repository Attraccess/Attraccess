import { ApiProperty } from '@nestjs/swagger';

export class IpadLockedAtStopDto {
  @ApiProperty({ description: 'The ID of the companion device' })
  id!: number;

  @ApiProperty({ description: 'The name of the iPad' })
  name!: string;
}

export class FailedSessionEndRuleResponseDto {
  @ApiProperty({
    description:
      'The iPads that the end of a session locks. While there is one, a session always keeps running when a device ' +
      'fails to stop, whatever `failedSessionEndAction` says',
    type: () => IpadLockedAtStopDto,
    isArray: true,
  })
  ipads!: IpadLockedAtStopDto[];
}
