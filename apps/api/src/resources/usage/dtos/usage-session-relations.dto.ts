import { ResourceFormAction } from '@attraccess/application-models';
import { ApiProperty, ApiSchema, getSchemaPath } from '@nestjs/swagger';
import { UserSummaryDto } from '../../../users-and-auth/users/dtos/paginatedUsersResponse.dto';

/**
 * The project of a usage session as the `ResourceUsage` schema describes it: the project with its owner as a user
 * summary (ATT-1449). The project endpoints keep the `Project` schema.
 */
@ApiSchema({ name: 'ResourceUsageProject' })
export class UsageSessionProjectDto {
  @ApiProperty({ description: 'The ID of the project' })
  id!: number;

  @ApiProperty({ description: 'When the project was created' })
  createdAt!: Date;

  @ApiProperty({ description: 'When the project was last updated' })
  updatedAt!: Date;

  @ApiProperty({ description: 'When the project was archived', required: false, nullable: true, type: Date })
  archivedAt!: Date | null;

  @ApiProperty({ description: 'The owner of the project', required: false, type: () => UserSummaryDto })
  owner?: UserSummaryDto;

  @ApiProperty({ description: 'The name of the project' })
  name!: string;

  @ApiProperty({ description: 'The description of the project', nullable: true, type: String })
  description!: string | null;

  @ApiProperty({ description: 'The logo of the project', nullable: true, type: String })
  logo!: string | null;
}

/**
 * A form submission of a usage session as the `ResourceUsage` schema describes it: the submitter is a user summary
 * (ATT-1449). The usage export keeps the `FormSubmission` schema.
 */
@ApiSchema({ name: 'ResourceUsageFormSubmission' })
export class UsageSessionFormSubmissionDto {
  @ApiProperty({ description: 'The ID of the form submission' })
  id!: number;

  @ApiProperty({ description: 'The ID of the form that the submission belongs to' })
  formId!: number;

  @ApiProperty({
    description: 'The form that the submission belongs to',
    required: false,
    allOf: [{ $ref: getSchemaPath('Form') }],
  })
  form?: object;

  @ApiProperty({ description: 'The data of the form submission', type: Object })
  data!: Record<string, unknown>;

  @ApiProperty({ description: 'The date and time the submission was created' })
  createdAt!: Date;

  @ApiProperty({ description: 'The date and time the submission was last updated' })
  updatedAt!: Date;

  @ApiProperty({ description: 'The ID of the user that submitted the form' })
  userId!: number;

  @ApiProperty({
    description: 'The user that submitted the form (null once deleted)',
    required: false,
    nullable: true,
    type: () => UserSummaryDto,
  })
  user?: UserSummaryDto | null;

  @ApiProperty({ description: 'The ID of the resource usage that the submission belongs to' })
  resourceUsageId!: number;

  @ApiProperty({
    description: 'The action that triggered the submission',
    enum: ResourceFormAction,
  })
  action!: ResourceFormAction;
}
