import { ApiProperty } from '@nestjs/swagger';

export class AccessIntroductionDto {
  @ApiProperty({ description: 'Whether the introduction is granted now; false after it was revoked', example: true })
  isGranted!: boolean;

  @ApiProperty({ description: 'When it was last granted or revoked', example: '2021-01-01T00:00:00.000Z' })
  changedAt!: Date;

  @ApiProperty({ description: 'Whether retraining is due for this introduction', example: false })
  isRetrainingDue!: boolean;
}

export class AccessGroupIntroductionDto extends AccessIntroductionDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The group of the introduction; null when the caller may not see that (hidden) group',
    example: 1,
  })
  groupId!: number | null;
}

export class AccessGroupDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'Laser cutters' })
  name!: string;

  @ApiProperty({
    description: "The user's introduction to the group, current or revoked",
    type: () => AccessIntroductionDto,
    nullable: true,
  })
  introduction!: AccessIntroductionDto | null;
}

export class AccessResourceDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'CO2 laser' })
  name!: string;

  @ApiProperty({ type: [Number], description: 'The groups of the resource the caller may see' })
  groupIds!: number[];

  @ApiProperty({
    description: "The user's introduction to this resource itself, current or revoked",
    type: () => AccessIntroductionDto,
    nullable: true,
  })
  introduction!: AccessIntroductionDto | null;

  @ApiProperty({
    description: "The user's introductions to groups of this resource, current or revoked",
    type: () => [AccessGroupIntroductionDto],
  })
  groupIntroductions!: AccessGroupIntroductionDto[];

  @ApiProperty({ description: 'Introducer of the resource, directly or through a group' })
  isIntroducer!: boolean;

  @ApiProperty({ description: 'Maintainer of the resource, directly or through a group' })
  isMaintainer!: boolean;

  @ApiProperty({ description: 'Whether retraining is due: every introduction with a retraining rule is overdue' })
  isRetrainingDue!: boolean;

  @ApiProperty({ description: 'Whether retraining keeps the user from starting a session on the resource' })
  isBlocked!: boolean;
}

export class UserResourceAccessDto {
  @ApiProperty({ description: 'The user may use every resource without an introduction (resources.update)' })
  mayUseEveryResource!: boolean;

  @ApiProperty({ type: () => [AccessGroupDto], description: 'The resource groups the caller may see, by name' })
  groups!: AccessGroupDto[];

  @ApiProperty({ type: () => [AccessResourceDto], description: 'Every resource, by name' })
  resources!: AccessResourceDto[];
}
