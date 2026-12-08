import { Controller, Get, Post, Put, Delete, Param, Body, ParseIntPipe, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';
import { ResourceMaintenanceSchedule } from './dtos/maintenance-records.dto';
import { toMaintenanceScheduleDto } from './dtos/maintenance-records.mapper';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Req } from '@nestjs/common';
import { CanManageMaintenance } from './canManageMaintenance.decorator';
import { MaintenanceScheduleService } from './maintenance-schedule.service';
import { ResourceMaintenanceService } from './maintenance.service';
import { CreateMaintenanceScheduleDto } from './dtos/create-maintenance-schedule.dto';
import { UpdateMaintenanceScheduleDto } from './dtos/update-maintenance-schedule.dto';
import { LicenseModuleType } from '../../license/license.service';
import { RequiresLicense } from '../../license/require-license.decorator';
import { ResourceListVisible } from '../visibility/resource-list-visible.interceptor';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../../license/license-refused.exception';

@RequiresLicense(LicenseModuleType.MAINTENANCE)
@ApiTags('Resource Maintenance Schedules')
@ResourceListVisible()
@Controller('resources/:resourceId/maintenance-schedules')
@Auth()
export class MaintenanceScheduleController {
  constructor(
    private readonly scheduleService: MaintenanceScheduleService,
    private readonly maintenanceService: ResourceMaintenanceService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List maintenance schedules for a resource',
    description:
      'Get all maintenance schedules for the given resource. Their current progress is included for people who may manage maintenance.',
    operationId: 'findMaintenanceSchedules',
  })
  @ApiParam({ name: 'resourceId', description: 'Resource ID', type: Number })
  @ApiResponse({ status: 200, description: 'List of schedules', type: [ResourceMaintenanceSchedule] })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Resource not found' })
  async findSchedules(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceMaintenanceSchedule[]> {
    const schedules = await this.scheduleService.findAllByResourceId(resourceId);
    // Progress counts sessions and hours, which not everyone who sees the schedules may see.
    const progress = (await this.maintenanceService.canManageMaintenance(req.user, resourceId))
      ? await this.scheduleService.getProgress(resourceId, schedules)
      : undefined;
    return schedules.map((schedule) => toMaintenanceScheduleDto(schedule, progress?.get(schedule.id)));
  }

  @Get(':scheduleId')
  @ApiOperation({
    summary: 'Get a maintenance schedule by ID',
    description: 'Get a single maintenance schedule',
    operationId: 'getMaintenanceSchedule',
  })
  @ApiParam({ name: 'resourceId', description: 'Resource ID', type: Number })
  @ApiParam({ name: 'scheduleId', description: 'Schedule ID', type: Number })
  @ApiResponse({ status: 200, description: 'Schedule', type: ResourceMaintenanceSchedule })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Schedule not found' })
  async getSchedule(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('scheduleId', ParseIntPipe) scheduleId: number,
  ): Promise<ResourceMaintenanceSchedule> {
    return toMaintenanceScheduleDto(await this.scheduleService.getOne(resourceId, scheduleId));
  }

  @Post()
  @CanManageMaintenance()
  @ApiOperation({
    summary: 'Create a maintenance schedule',
    description: 'Create a new maintenance schedule for the resource',
    operationId: 'createMaintenanceSchedule',
  })
  @ApiParam({ name: 'resourceId', description: 'Resource ID', type: Number })
  @ApiResponse({ status: 201, description: 'Schedule created', type: ResourceMaintenanceSchedule })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: `Forbidden, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}` })
  @ApiResponse({ status: 404, description: 'Resource not found' })
  async createSchedule(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() dto: CreateMaintenanceScheduleDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceMaintenanceSchedule> {
    return toMaintenanceScheduleDto(
      await this.scheduleService.create(
        resourceId,
        dto,
        req.user.id,
        req.user.authenticationMethod ?? 'session',
        req.user.apiTokenId,
      ),
    );
  }

  @Put(':scheduleId')
  @CanManageMaintenance()
  @ApiOperation({
    summary: 'Update a maintenance schedule',
    description: 'Update an existing maintenance schedule',
    operationId: 'updateMaintenanceSchedule',
  })
  @ApiParam({ name: 'resourceId', description: 'Resource ID', type: Number })
  @ApiParam({ name: 'scheduleId', description: 'Schedule ID', type: Number })
  @ApiResponse({ status: 200, description: 'Schedule updated', type: ResourceMaintenanceSchedule })
  @ApiResponse({ status: 400, description: 'Bad request' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: `Forbidden, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}` })
  @ApiResponse({ status: 404, description: 'Schedule not found' })
  async updateSchedule(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('scheduleId', ParseIntPipe) scheduleId: number,
    @Body() dto: UpdateMaintenanceScheduleDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceMaintenanceSchedule> {
    return toMaintenanceScheduleDto(
      await this.scheduleService.update(
        resourceId,
        scheduleId,
        dto,
        req.user.id,
        req.user.authenticationMethod ?? 'session',
        req.user.apiTokenId,
      ),
    );
  }

  @Delete(':scheduleId')
  @CanManageMaintenance()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a maintenance schedule',
    description: 'Delete a maintenance schedule',
    operationId: 'deleteMaintenanceSchedule',
  })
  @ApiParam({ name: 'resourceId', description: 'Resource ID', type: Number })
  @ApiParam({ name: 'scheduleId', description: 'Schedule ID', type: Number })
  @ApiResponse({ status: 204, description: 'Schedule deleted' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: `Forbidden, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}` })
  @ApiResponse({ status: 404, description: 'Schedule not found' })
  async deleteSchedule(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('scheduleId', ParseIntPipe) scheduleId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.scheduleService.delete(
      resourceId,
      scheduleId,
      req.user.id,
      req.user.authenticationMethod ?? 'session',
      req.user.apiTokenId,
    );
  }
}
