import { ApiProperty } from '@nestjs/swagger';
import { IntroductionHistoryAction, type UserIntroductionRecord } from '@attraccess/application-models';

export class IntroductionTargetDto {
  @ApiProperty({ description: 'The ID of the resource or resource group', example: 1 })
  id!: number;

  @ApiProperty({ description: 'The name of the resource or resource group', example: 'Laser cutter' })
  name!: string;
}

export class IntroductionGroupTargetDto extends IntroductionTargetDto {
  @ApiProperty({
    description: 'The resources in the group now, which the introduction covers',
    type: () => [IntroductionTargetDto],
  })
  resources!: IntroductionTargetDto[];
}

export class UserIntroductionDto {
  @ApiProperty({ description: 'The unique identifier of the introduction', example: 1 })
  id!: number;

  @ApiProperty({
    description: 'The resource the user was introduced to; null for a group introduction',
    type: () => IntroductionTargetDto,
    nullable: true,
  })
  resource!: IntroductionTargetDto | null;

  @ApiProperty({
    description: 'The resource group the user was introduced to; null for an introduction to a single resource',
    type: () => IntroductionGroupTargetDto,
    nullable: true,
  })
  resourceGroup!: IntroductionGroupTargetDto | null;

  @ApiProperty({ description: 'Whether the introduction is granted now; false after it was revoked', example: true })
  isGranted!: boolean;

  @ApiProperty({
    description:
      'Whether retraining is due for this introduction. The user may then be blocked, if the resource or group says so.',
    example: false,
  })
  isRetrainingDue!: boolean;

  @ApiProperty({
    description: 'When the introduction was last granted or revoked',
    example: '2021-01-01T00:00:00.000Z',
  })
  changedAt!: Date;

  @ApiProperty({
    description: 'The comment of the last grant or revocation',
    type: String,
    nullable: true,
    example: 'Missed the introduction to the laser',
  })
  comment!: string | null;
}

export function toUserIntroductionDto(
  record: UserIntroductionRecord & { isRetrainingDue: boolean },
): UserIntroductionDto {
  return {
    id: record.id,
    resource: record.resource,
    resourceGroup: record.resourceGroup,
    isGranted: record.latest?.action === IntroductionHistoryAction.GRANT,
    isRetrainingDue: record.isRetrainingDue,
    changedAt: record.latest?.createdAt ?? record.createdAt,
    comment: record.latest?.comment ?? null,
  };
}
