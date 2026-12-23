import { ApiProperty } from '@nestjs/swagger';

export class FirstTimeSetupStepsDto {
  @ApiProperty({
    description: 'Whether the app settings step (URLs and license) is completed.',
    example: true,
  })
  app!: boolean;

  @ApiProperty({
    description: 'Whether the SMTP settings step is completed.',
    example: false,
  })
  smtp!: boolean;

  @ApiProperty({
    description: 'Whether at least one admin user has been created.',
    example: false,
  })
  admin!: boolean;

  @ApiProperty({
    description:
      'Whether the first admin user has verified their email. False during the unverified-admin limbo state.',
    example: false,
  })
  adminEmailVerified!: boolean;
}

export class FirstTimeSetupStatusDto {
  @ApiProperty({
    description: 'Whether first-time setup is still available (no users exist yet).',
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
    description:
      'The choice already made in the setup about the license server. Null without one, and after the setup.',
    type: Boolean,
    nullable: true,
  })
  licenseServerEnabled!: boolean | null;

  @ApiProperty({
    description: 'The choice already made in the setup about telemetry. Null without one, and after the setup.',
    type: Boolean,
    nullable: true,
  })
  telemetryEnabled!: boolean | null;
}
