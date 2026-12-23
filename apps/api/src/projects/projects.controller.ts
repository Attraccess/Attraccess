import {
  Controller,
  Body,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
  Delete,
} from '@nestjs/common';

import { ApiTags, ApiConsumes, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { RetryAfterInterceptor } from '../users-and-auth/rate-limiting/retry-after.interceptor';
import { FileStorageService } from '../common/services/file-storage.service';

import { ProjectAccessService, type ProjectWithAccess } from './project-access.service';

import { ProjectUsageService } from './project-usage.service';

import { ProjectsService } from './projects.service';

import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';

import { FileInterceptor } from '@nestjs/platform-express';
import { singleFileUploadLimits } from '../config/storage.config';

import { FileUpload } from '../common/types/file-upload.types';

import { CreateProjectDto } from './dto/create.dto';

import { GetProjectUsageHistoryQueryDto } from './dto/get-project-usage-history-query.dto';

import { ProjectWithAccessDto } from './dto/project-access.dto';

import { ProjectUsageHistoryResponseDto } from './dto/project-usage-history-response.dto';

import { ProjectUsageStatsQueryDto } from './dto/project-usage-stats-query.dto';

import { ProjectUsageStatsDto } from './dto/project-usage-stats.dto';

import { UpdateProjectDto } from './dto/update.dto';

import { computeNextPage } from '../types/response';

import { FindManyProjectsQueryDto } from './dto/find-many-query.dto';

import { FindManyProjectsResponseDto } from './dto/find-many-response.dto';

import { toUserSummary, type ProjectRecord } from '@attraccess/application-models';

import { ProjectInvitationDto, toProjectDto, toProjectInvitationDto, toProjectMemberDto } from './dto/project.dto';

import { CreateProjectInvitationDto } from './dto/create-project-invitation.dto';

import { ProjectMembersResponseDto } from './dto/project-members-response.dto';

@ApiTags('Projects')
@Controller('projects')
export class ProjectsController {
  constructor(
    protected readonly projectsService: ProjectsService,
    protected readonly fileStorageService: FileStorageService,
    protected readonly projectUsageService: ProjectUsageService,
    protected readonly projectAccessService: ProjectAccessService,
  ) {}

  @Post()
  @Auth()
  @ApiOperation({ summary: 'Create a project', operationId: 'createProject' })
  @ApiResponse({ status: 201, description: 'The project was created successfully.', type: ProjectWithAccessDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('logo', { limits: singleFileUploadLimits() }))
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() data: CreateProjectDto,
    @UploadedFile() logo?: FileUpload,
  ): Promise<ProjectWithAccessDto> {
    if (logo) {
      data.logo = logo;
    }
    const project = await this.projectsService.create(
      req.user.id,
      data,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
    const projectWithAccess = await this.projectAccessService.getAccessOrThrow(req.user.id, project.id);
    return this.transformProject(projectWithAccess);
  }

  @Put(':id')
  @Auth()
  @ApiOperation({ summary: 'Update a project', operationId: 'updateProject' })
  @ApiResponse({ status: 200, description: 'The project was updated successfully.', type: ProjectWithAccessDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('logo', { limits: singleFileUploadLimits() }))
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() data: UpdateProjectDto,
    @UploadedFile() logo?: FileUpload,
  ): Promise<ProjectWithAccessDto> {
    if (logo) {
      data.logo = logo;
    }
    const project = await this.projectsService.updateOne(
      req.user.id,
      id,
      data,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
    const projectWithAccess = await this.projectAccessService.getAccessOrThrow(req.user.id, project.id);
    return this.transformProject(projectWithAccess);
  }

  @Get(':id/usage/history')
  @Auth()
  @ApiOperation({ summary: 'Get usage history for a project', operationId: 'getProjectUsageHistory' })
  @ApiResponse({
    status: 200,
    description: 'Usage history retrieved successfully.',
    type: ProjectUsageHistoryResponseDto,
  })
  async getUsageHistory(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: GetProjectUsageHistoryQueryDto,
  ): Promise<ProjectUsageHistoryResponseDto> {
    return await this.projectUsageService.getProjectUsageHistory(req.user, id, query);
  }

  @Get(':id/usage/stats')
  @Auth()
  @ApiOperation({ summary: 'Get aggregated usage statistics for a project', operationId: 'getProjectUsageStats' })
  @ApiResponse({
    status: 200,
    description: 'Usage statistics retrieved successfully.',
    type: ProjectUsageStatsDto,
  })
  async getUsageStats(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Query() query: ProjectUsageStatsQueryDto,
  ): Promise<ProjectUsageStatsDto> {
    return await this.projectUsageService.getProjectUsageStats(req.user.id, id, query);
  }

  protected transformProject(project: ProjectWithAccess | ProjectRecord): ProjectWithAccessDto {
    return {
      ...toProjectDto(project),
      ...('access' in project ? { access: project.access } : {}),
      logo: project.logo ? this.fileStorageService.getPublicPath(`projects/${project.id}`, project.logo) : null,
    } as ProjectWithAccessDto;
  }

  @Get()
  @Auth()
  @ApiOperation({ summary: 'Find many projects', operationId: 'findManyProjects' })
  @ApiResponse({ status: 200, description: 'The list of projects.', type: FindManyProjectsResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  async findMany(
    @Req() req: AuthenticatedRequest,
    @Query() query: FindManyProjectsQueryDto,
  ): Promise<FindManyProjectsResponseDto> {
    const projects = await this.projectsService.findMany(req.user.id, query);
    const total = await this.projectsService.getTotalCount(req.user.id, query);

    return {
      data: projects.map(this.transformProject.bind(this)),
      total,
      page: query.page,
      limit: query.limit,
      nextPage: computeNextPage(query.page, query.limit, total),
    };
  }

  @Get(':id')
  @Auth()
  @ApiOperation({ summary: 'Get one project', operationId: 'findOneProject' })
  @ApiResponse({ status: 200, description: 'The project.', type: ProjectWithAccessDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  async getOne(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number): Promise<ProjectWithAccessDto> {
    const project = await this.projectAccessService.getAccessOrThrow(req.user.id, id);
    return this.transformProject(project);
  }

  @Delete(':id')
  @Auth()
  @ApiOperation({ summary: 'Delete a project', operationId: 'deleteOneProject' })
  @ApiResponse({ status: 204, description: 'The project has been successfully deleted.' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  async deleteOne(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.projectsService.deleteOne(
      req.user.id,
      id,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
  }

  @Post(':id/archive')
  @Auth()
  @ApiOperation({ summary: 'Archive a project', operationId: 'archiveProject' })
  @ApiResponse({ status: 200, description: 'The project was archived successfully.', type: ProjectWithAccessDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  async archive(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ProjectWithAccessDto> {
    await this.projectsService.archiveOne(
      req.user.id,
      id,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
    const projectWithAccess = await this.projectAccessService.getAccessOrThrow(req.user.id, id);
    return this.transformProject(projectWithAccess);
  }

  @Post(':id/unarchive')
  @Auth()
  @ApiOperation({ summary: 'Unarchive a project', operationId: 'unarchiveProject' })
  @ApiResponse({ status: 200, description: 'The project was unarchived successfully.', type: ProjectWithAccessDto })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  async unarchive(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ProjectWithAccessDto> {
    await this.projectsService.unarchiveOne(
      req.user.id,
      id,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
    const projectWithAccess = await this.projectAccessService.getAccessOrThrow(req.user.id, id);
    return this.transformProject(projectWithAccess);
  }

  @Get(':id/members')
  @Auth()
  @ApiOperation({ summary: 'List project members', operationId: 'listProjectMembers' })
  @ApiResponse({ status: 200, type: ProjectMembersResponseDto })
  async listMembers(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ProjectMembersResponseDto> {
    const project = await this.projectAccessService.ensureOwner(req.user.id, id);
    const members = await this.projectsService.listMembers(id);

    return {
      owner: toUserSummary(project.owner as NonNullable<typeof project.owner>),
      members: members.map(toProjectMemberDto),
    };
  }

  @Delete(':id/members/:memberId')
  @Auth()
  @ApiOperation({ summary: 'Remove a project member', operationId: 'removeProjectMember' })
  @ApiResponse({ status: 204 })
  async removeMember(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('memberId', ParseIntPipe) memberId: number,
  ): Promise<void> {
    await this.projectsService.removeMember(
      req.user.id,
      id,
      memberId,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
  }

  @Get(':id/invitations')
  @Auth()
  @ApiOperation({ summary: 'List project invitations', operationId: 'listProjectInvitations' })
  @ApiResponse({ status: 200, type: ProjectInvitationDto, isArray: true })
  async listInvitations(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<ProjectInvitationDto[]> {
    await this.projectAccessService.ensureOwner(req.user.id, id);
    return (await this.projectsService.listProjectInvitations(id)).map(toProjectInvitationDto);
  }

  @Post(':id/invitations')
  @Auth()
  @ApiOperation({ summary: 'Create a project invitation', operationId: 'createProjectInvitation' })
  @ApiResponse({ status: 201, type: ProjectInvitationDto })
  @ApiResponse({ status: 429, description: 'Too many invitations sent by this user or to the invited user.' })
  @UseInterceptors(RetryAfterInterceptor)
  async createInvitation(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() data: CreateProjectInvitationDto,
  ): Promise<ProjectInvitationDto> {
    return toProjectInvitationDto(
      await this.projectsService.createProjectInvitation(
        req.user.id,
        id,
        data.invitedUserId,
        data.role,
        req.user.authenticationMethod ?? 'session',
        req.user.apiTokenId,
      ),
    );
  }

  @Post(':id/invitations/:invitationId/resend')
  @Auth()
  @ApiOperation({ summary: 'Resend a project invitation', operationId: 'resendProjectInvitation' })
  @ApiResponse({ status: 200, type: ProjectInvitationDto })
  @ApiResponse({ status: 429, description: 'Too many invitations sent by this user or to the invited user.' })
  @UseInterceptors(RetryAfterInterceptor)
  async resendInvitation(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('invitationId', ParseIntPipe) invitationId: number,
  ): Promise<ProjectInvitationDto> {
    return toProjectInvitationDto(
      await this.projectsService.resendProjectInvitation(
        req.user.id,
        id,
        invitationId,
        req.user.authenticationMethod ?? 'session',
        req.user.apiTokenId,
      ),
    );
  }

  @Delete(':id/invitations/:invitationId')
  @Auth()
  @ApiOperation({ summary: 'Cancel a project invitation', operationId: 'cancelProjectInvitation' })
  @ApiResponse({ status: 200, type: ProjectInvitationDto })
  async cancelInvitation(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('invitationId', ParseIntPipe) invitationId: number,
  ): Promise<ProjectInvitationDto> {
    return toProjectInvitationDto(
      await this.projectsService.cancelProjectInvitation(
        req.user.id,
        id,
        invitationId,
        req.user.authenticationMethod ?? 'session',
        req.user.apiTokenId,
      ),
    );
  }
}
