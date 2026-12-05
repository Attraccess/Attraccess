import { ApiProperty } from '@nestjs/swagger';
import { UserSummaryDto } from '../../users-and-auth/users/dtos/paginatedUsersResponse.dto';
import { ProjectMemberDto } from './project.dto';

export class ProjectMembersResponseDto {
  @ApiProperty({ type: () => UserSummaryDto })
  owner!: UserSummaryDto;

  @ApiProperty({ type: () => ProjectMemberDto, isArray: true })
  members!: ProjectMemberDto[];
}
