import { UserDto } from './user.dto';
import { PaginatedResponseWithNextPage } from '../../../types/response';
import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import type { UserSummary } from '@attraccess/application-models';

/**
 * A user as everyone may see them next to something they did: the name to show, nothing else (ATT-1449). Every
 * response that embeds another user uses this schema; the full account is only on the user admin endpoints.
 */
@ApiSchema({ name: 'UserSummaryDto' })
export class UserSummaryDto implements UserSummary {
  @ApiProperty({ description: 'The unique identifier of the user', example: 1 })
  id: number;

  @ApiProperty({ description: 'The username of the user', example: 'johndoe' })
  username: string;

  @ApiProperty({ type: String, nullable: true, description: 'The first name of the user', example: 'Ada' })
  firstName: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The last name of the user', example: 'Lovelace' })
  lastName: string | null;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Whether the account was deleted; the name is then kept for display only',
  })
  isDeleted?: boolean;
}

export class PaginatedUserSummariesResponseDto extends PaginatedResponseWithNextPage<UserSummaryDto> {
  @ApiProperty({ type: [UserSummaryDto] })
  data: UserSummaryDto[];
}

export class PaginatedUsersResponseDto extends PaginatedResponseWithNextPage<UserDto> {
  @ApiProperty({ type: [UserDto] })
  data: UserDto[];
}
