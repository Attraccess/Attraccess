import { ResourceMaintenance } from './dtos/maintenance-records.dto';
import { toMaintenanceDto } from './dtos/maintenance-records.mapper';

import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';

import { Controller, Get, NotFoundException, Param, ParseIntPipe, Query, Req, Body, Post } from '@nestjs/common';

import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';

import { LicenseModuleType } from '../../license/license.service';

import { RequiresLicense, SkipLicenseCheck } from '../../license/require-license.decorator';

import {
  CanManageMaintenanceResponseDto,
  ListMaintenancesDto,
  PaginatedMaintenanceResponse,
  CreateMaintenanceDto,
} from './dtos/index';

import { ResourceMaintenanceService } from './maintenance.service';
import { CanManageMaintenance } from './canManageMaintenance.decorator';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../../license/license-refused.exception';

@RequiresLicense(LicenseModuleType.MAINTENANCE)
@ApiTags('Resource Maintenances')
@ResourceListVisible()
@Controller('resources/:resourceId/maintenances')
@Auth()
export class ResourceMaintenanceController {
  constructor(protected readonly maintenanceService: ResourceMaintenanceService) {}

  @Get('can-manage')
  // Also asked for "Mark healthy" and the operating duration, which are not maintenance.
  @SkipLicenseCheck()
  @ApiOperation({
    summary: 'Check if user can manage maintenance',
    description: 'Check if the authenticated user has permission to manage maintenance for the specified resource',
    operationId: 'canManageMaintenance',
  })
  @ApiParam({
    name: 'resourceId',
    description: 'The ID of the resource',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'Permission check completed successfully',
    type: CanManageMaintenanceResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  @ApiResponse({
    status: 404,
    description: 'Resource not found',
  })
  async canManageMaintenance(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<CanManageMaintenanceResponseDto> {
    const canManage = await this.maintenanceService.canManageMaintenance(request.user, resourceId);

    return {
      canManage,
      resourceId,
    };
  }

  @Get()
  @ApiOperation({
    summary: 'Get maintenances for a resource',
    description: 'Retrieve paginated list of maintenances for a specific resource with optional filtering',
    operationId: 'findMaintenances',
  })
  @ApiParam({
    name: 'resourceId',
    description: 'The ID of the resource',
    type: Number,
  })
  @ApiQuery({
    name: 'page',
    description: 'Page number for pagination',
    required: false,
    type: Number,
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    description: 'Number of items per page',
    required: false,
    type: Number,
    example: 10,
  })
  @ApiQuery({
    name: 'includeUpcoming',
    description: 'Include upcoming maintenances (start time in the future)',
    required: false,
    type: Boolean,
    example: true,
  })
  @ApiQuery({
    name: 'includeActive',
    description: 'Include active maintenances (currently ongoing)',
    required: false,
    type: Boolean,
    example: true,
  })
  @ApiQuery({
    name: 'includePast',
    description: 'Include past maintenances (already finished)',
    required: false,
    type: Boolean,
    example: false,
  })
  @ApiResponse({
    status: 200,
    description: 'Maintenances retrieved successfully',
    type: PaginatedMaintenanceResponse,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  @ApiResponse({
    status: 404,
    description: 'Resource not found',
  })
  async getMaintenances(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Query() query: ListMaintenancesDto,
  ): Promise<PaginatedMaintenanceResponse> {
    const page = await this.maintenanceService.findMaintenances(resourceId, query);
    return { ...page, data: page.data.map(toMaintenanceDto) };
  }

  @Get(':maintenanceId')
  @ApiOperation({
    summary: 'Get a specific maintenance by ID',
    description: 'Retrieve details of a specific maintenance',
    operationId: 'getMaintenance',
  })
  @ApiParam({
    name: 'resourceId',
    description: 'The ID of the resource',
    type: Number,
  })
  @ApiParam({
    name: 'maintenanceId',
    description: 'The ID of the maintenance',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'Maintenance retrieved successfully',
    type: ResourceMaintenance,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  @ApiResponse({
    status: 404,
    description: 'Maintenance not found',
  })
  async getMaintenance(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('maintenanceId', ParseIntPipe) maintenanceId: number,
  ): Promise<ResourceMaintenance> {
    const maintenance = await this.maintenanceService.getMaintenanceById(maintenanceId);

    if (maintenance.resourceId !== resourceId) {
      throw new NotFoundException('Maintenance not found');
    }

    return toMaintenanceDto(maintenance);
  }

  @Post()
  @CanManageMaintenance()
  @ApiOperation({
    summary: 'Create a maintenance for a resource',
    description: 'Create a new maintenance schedule for a specific resource',
    operationId: 'createMaintenance',
  })
  @ApiParam({
    name: 'resourceId',
    description: 'The ID of the resource',
    type: Number,
  })
  @ApiResponse({
    status: 201,
    description: 'Maintenance created successfully',
    type: ResourceMaintenance,
  })
  @ApiResponse({
    status: 400,
    description: 'Bad request - invalid maintenance data',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  @ApiResponse({
    status: 403,
    description: `Forbidden - User does not have permission to manage maintenances for this resource, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`,
  })
  @ApiResponse({
    status: 404,
    description: 'Resource not found',
  })
  async createMaintenance(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() dto: CreateMaintenanceDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<ResourceMaintenance> {
    return toMaintenanceDto(await this.maintenanceService.createMaintenance(resourceId, dto, request.user?.id));
  }

  @Post(':maintenanceId/finish')
  @CanManageMaintenance()
  @ApiOperation({
    summary: 'Mark a maintenance as done',
    description:
      'Finish an active (started, not yet finished) maintenance, before or after its expected end. Sets completedAt, ' +
      'completedBy and endTime to now, so the actual end replaces the estimate. Only finishing ends a maintenance; ' +
      'its endTime never does. Only maintenance users can call this.',
    operationId: 'finishMaintenance',
  })
  @ApiParam({
    name: 'resourceId',
    description: 'The ID of the resource',
    type: Number,
  })
  @ApiParam({
    name: 'maintenanceId',
    description: 'The ID of the maintenance',
    type: Number,
  })
  @ApiResponse({
    status: 200,
    description: 'Maintenance marked as done successfully',
    type: ResourceMaintenance,
  })
  @ApiResponse({
    status: 400,
    description: 'Bad request - maintenance is already finished or has not started yet',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - User is not authenticated',
  })
  @ApiResponse({
    status: 403,
    description: `Forbidden - User does not have permission to manage maintenances for this resource, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`,
  })
  @ApiResponse({
    status: 404,
    description: 'Maintenance not found',
  })
  async finishMaintenance(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('maintenanceId', ParseIntPipe) maintenanceId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<ResourceMaintenance> {
    const maintenance = await this.maintenanceService.getMaintenanceById(maintenanceId);

    if (maintenance.resourceId !== Number(resourceId)) {
      throw new NotFoundException('Maintenance not found');
    }

    return toMaintenanceDto(
      await this.maintenanceService.finishMaintenance(maintenanceId, { userId: request.user?.id }),
    );
  }
}
