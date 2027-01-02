import { ApiProperty } from '@nestjs/swagger';

export class FirstTimeSetupStepsDto {
  @ApiProperty({
    description: 'Whether the application address is stored.',
    example: true,
  })
  app!: boolean;

  @ApiProperty({
    description: 'Whether the SMTP settings step is completed.',
    example: false,
  })
  smtp!: boolean;

  @ApiProperty({
    description:
      'Whether the stored license keys together give a valid license. A stored key alone is not enough. Always false ' +
      'once the setup is no longer available.',
    example: false,
  })
  license!: boolean;

  @ApiProperty({
    description: 'Whether at least one admin user has been created, or the setup is recorded as done.',
    example: false,
  })
  admin!: boolean;

  @ApiProperty({
    description:
      'Whether the first admin user has verified their email, or the setup is recorded as done. False during the unverified-admin limbo state.',
    example: false,
  })
  adminEmailVerified!: boolean;
}

export class FirstTimeSetupStatusDto {
  @ApiProperty({
    description:
      'Whether first-time setup is still available (no account yet, or only one whose email address is not confirmed, and the setup is not recorded as done).',
    example: true,
  })
  available!: boolean;

  @ApiProperty({
    description: 'Which wizard steps are already completed. Used to open the first incomplete step.',
    type: FirstTimeSetupStepsDto,
  })
  stepsCompleted!: FirstTimeSetupStepsDto;

  @ApiProperty({
    description:
      'The application URL that is already stored, for example from the domain of the device. Null without one, and after the setup.',
    type: String,
    nullable: true,
  })
  url!: string | null;

  @ApiProperty({
    description: 'The public internet URL that is already stored. Null without one, and after the setup.',
    type: String,
    nullable: true,
  })
  publicInternetUrl!: string | null;
}
