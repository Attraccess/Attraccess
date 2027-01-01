import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  UseInterceptors,
  UploadedFile,
  Req,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { singleFileUploadLimits } from '../config/storage.config';
import { ApiTags, ApiOperation, ApiResponse, ApiConsumes } from '@nestjs/swagger';
import { ResourcesService } from './resources.service';
import { UpdateResourceDto } from './dtos/updateResource.dto';
import { CreateResourceDto } from './dtos/createResource.dto';
import { ListResourcesDto } from './dtos/listResources.dto';
import type { ResourceRecord } from '@attraccess/application-models';
import { Resource, toResourceDto } from './dtos/resource.dto';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { FileUpload } from '../common/types/file-upload.types';
import { ResourceListVisibilityService } from './visibility/resource-list-visibility.service';
import { PaginatedResourceResponseDto } from './dtos/paginatedResourceResponse.dto';
import { ResourceImageService } from './resourceImage.service';
import { ResourceActivityVisibilityService } from './usage/authorization/resource-activity-visibility.service';
import { ResourceIntroducersService } from './introducers/resourceIntroducers.service';
import { isActiveUsage } from './usage/sessions/active-usage';
import { ResourceListVisible } from './visibility/resource-list-visible.interceptor';
import { RecentlyUsedResourcesService } from './usage/recently-used/recently-used-resources.service';
import { RecentlyUsedResourceDto } from './dtos/recentlyUsedResource.dto';
import { GetRecentlyUsedResourcesQueryDto } from './dtos/getRecentlyUsedResourcesQuery.dto';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../license/license-refused.exception';

const IN_USE_PAGE_SIZE = 100;

@ApiTags('Resources')
@ResourceListVisible()
@Controller('resources')
export class ResourcesController {
  constructor(
    private readonly resourcesService: ResourcesService,
    private readonly resourceImageService: ResourceImageService,
    private readonly activityVisibility: ResourceActivityVisibilityService,
    private readonly introducers: ResourceIntroducersService,
    private readonly listVisibility: ResourceListVisibilityService,
    private readonly recentlyUsed: RecentlyUsedResourcesService,
  ) {}

  private transformResource(resource: ResourceRecord, viewer: AuthenticatedRequest['user']): Resource {
    return toResourceDto(
      {
        ...resource,
        imageFilename: resource.imageFilename
          ? this.resourceImageService.getPublicPath(resource.id, resource.imageFilename)
          : null,
      },
      viewer,
    );
  }

  @Post()
  @ApiOperation({ summary: 'Create a new resource', operationId: 'createOneResource' })
  @ApiResponse({
    status: 201,
    description: 'The resource has been successfully created.',
    type: Resource,
  })
  @ApiResponse({
    status: 403,
    description: `Forbidden - missing resources.create permission, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}.`,
  })
  @Auth('resources.create')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('image', { limits: singleFileUploadLimits }))
  async createOne(
    @Body() createDto: CreateResourceDto,
    @Req() req: AuthenticatedRequest,
    @UploadedFile() image?: FileUpload,
  ): Promise<Resource> {
    const resource = await this.resourcesService.createResource(createDto, image, req.user);
    return this.transformResource(resource, req.user);
  }

  @Get()
  @Auth()
  @ApiOperation({ summary: 'Get all resources', operationId: 'getAllResources' })
  @ApiResponse({
    status: 200,
    description: 'List of resources with pagination.',
    type: PaginatedResourceResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  async getAll(
    @Query() query: ListResourcesDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<PaginatedResourceResponseDto> {
    let onlyWithPermissionForUserId: number | undefined;

    if (!req.user.effectivePermissions?.has('resources.update')) {
      if (query.onlyWithPermissions === true) {
        onlyWithPermissionForUserId = req.user.id;
      }
    }

    // Filtered in the query, so the page and its total count only the machines the caller may see.
    const permittedForUserId = await this.listVisibility.permittedForUserId(req.user);

    const resources = await this.resourcesService.listResources({
      page: query.page,
      limit: query.limit,
      search: query.search,
      groupId: query.groupId,
      ids: query.ids,
      onlyInUseByUserId: query.onlyInUseByMe ? req.user.id : undefined,
      onlyWithPermissionForUserId,
      permittedForUserId,
    });

    return {
      ...resources,
      data: resources.data.map((resource) => this.transformResource(resource, req.user)),
      visibilityScope: permittedForUserId === undefined ? 'all' : 'permitted',
    };
  }

  @Get('in-use')
  @Auth()
  @ApiOperation({ summary: 'Get all resources in use', operationId: 'getAllResourcesInUse' })
  @ApiResponse({
    status: 200,
    description: 'List of resources in use.',
    type: [Resource],
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  async getAllInUse(@Req() req: AuthenticatedRequest): Promise<Resource[]> {
    // Every in-use machine, not one page: the visibility filter below would otherwise drop machines past the first page.
    const permittedForUserId = await this.listVisibility.permittedForUserId(req.user);
    const inUse: ResourceRecord[] = [];
    for (let page = 1; ; page++) {
      const { data, total } = await this.resourcesService.listResources({
        onlyInUse: true,
        returnUsingUser: true,
        permittedForUserId,
        page,
        limit: IN_USE_PAGE_SIZE,
      });
      inUse.push(...data);
      if (data.length === 0 || page * IN_USE_PAGE_SIZE >= total) break;
    }
    const access = await this.activityVisibility.resolveMany(
      req.user,
      inUse.map((resource) => resource.id),
    );
    // Machines the viewer may not see activity for are left out: they have no in-use entry for this viewer.
    return this.activityVisibility
      .applyToResources(inUse, access, req.user.id)
      .filter((resource) => resource.usages.length > 0)
      .map((resource) => this.transformResource(resource, req.user));
  }

  // Declared before ':id', which would take "recently-used" for a resource id.
  @Get('recently-used')
  @Auth()
  @ApiOperation({
    summary: 'Get the resources the current user used last',
    description:
      'One entry per resource, newest use first: own sessions and door actions, never sessions the user only ' +
      'supervised. Only resources the user may see in the resource overview are listed.',
    operationId: 'getRecentlyUsedResources',
  })
  @ApiResponse({ status: 200, description: 'The recently used resources.', type: [RecentlyUsedResourceDto] })
  @ApiResponse({ status: 400, description: 'Bad Request - limit outside 1-20' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  async getRecentlyUsed(
    @Query() query: GetRecentlyUsedResourcesQueryDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<RecentlyUsedResourceDto[]> {
    const entries = await this.recentlyUsed.list(req.user, query.limit);
    return entries.map(({ resource, lastUsedAt, canStart, inUseByMe }) => ({
      resource: this.transformResource(resource, req.user),
      lastUsedAt,
      canStart,
      inUseByMe,
    }));
  }

  @Get(':id')
  @Auth()
  @ApiOperation({ summary: 'Get a resource by ID', operationId: 'getOneResourceById' })
  @ApiResponse({
    status: 200,
    description: 'The found resource.',
    type: Resource,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  @ApiResponse({
    status: 404,
    description: 'Resource not found',
  })
  async getOneById(@Param('id', ParseIntPipe) id: number, @Req() req: AuthenticatedRequest): Promise<Resource> {
    const resource = await this.resourcesService.getResourceById(id);
    // Only the current session is embedded; past sessions are read through usage/history, which has its own rule.
    resource.usages = (resource.usages ?? []).filter(isActiveUsage);
    const access = await this.activityVisibility.resolveMany(req.user, [id]);
    const [visible] = this.activityVisibility.applyToResources([resource], access, req.user.id);
    // The embedded introductions are the full access list; they follow the same rule as the People tab.
    const introductions = (await this.introducers.canViewAccessLists(id, req.user)) ? visible.introductions : [];
    return this.transformResource({ ...visible, introductions }, req.user);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update a resource', operationId: 'updateOneResource' })
  @ApiResponse({
    status: 200,
    description: 'The resource has been successfully updated.',
    type: Resource,
  })
  @Auth('resources.update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('image', { limits: singleFileUploadLimits }))
  async updateOne(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateDto: UpdateResourceDto,
    @Req() req: AuthenticatedRequest,
    @UploadedFile() image?: FileUpload,
  ): Promise<Resource> {
    const resource = await this.resourcesService.updateResource(id, updateDto, image, req.user);
    return this.transformResource(resource, req.user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a resource', operationId: 'deleteOneResource' })
  @ApiResponse({
    status: 204,
    description: 'The resource has been successfully deleted.',
  })
  @Auth('resources.delete')
  async deleteOne(@Param('id', ParseIntPipe) id: number, @Req() req: AuthenticatedRequest): Promise<void> {
    await this.resourcesService.deleteResource(id, req.user);
  }
}
