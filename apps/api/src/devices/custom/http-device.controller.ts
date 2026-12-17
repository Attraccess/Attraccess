import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { INVALID, NOT_FOUND } from './controller-responses';
import { CustomDeviceService } from './custom-device.service';
import { CustomDeviceDto, SaveCustomDeviceDto } from './dto/custom-device.dto';
import {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
  TestCustomDeviceConnectionDto,
  TestCustomDeviceStateDto,
} from './dto/trial.dto';
import { CustomDeviceTrialService } from './trial/custom-device-trial.service';

/** HTTP devices: only HTTP connections, states and actions; no events and no availability. */
@ApiTags('Devices')
@Controller('devices/http')
@Auth('resources.update')
export class HttpDeviceController {
  constructor(
    private readonly devices: CustomDeviceService,
    private readonly trials: CustomDeviceTrialService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'All HTTP devices', operationId: 'httpDevicesGetAll' })
  @ApiResponse({ status: 200, type: CustomDeviceDto, isArray: true })
  getAll(): Promise<CustomDeviceDto[]> {
    return this.devices.list('http');
  }

  @Get(':id')
  @ApiOperation({ summary: 'One HTTP device', operationId: 'httpDevicesGetOneById' })
  @ApiResponse({ status: 200, type: CustomDeviceDto })
  @ApiResponse(NOT_FOUND)
  getOneById(@Param('id', ParseUUIDPipe) id: string): Promise<CustomDeviceDto> {
    return this.devices.get('http', id);
  }

  @Post()
  @ApiOperation({ summary: 'Define an HTTP device', operationId: 'httpDevicesCreateOne' })
  @ApiResponse({ status: 201, type: CustomDeviceDto })
  @ApiResponse(INVALID)
  createOne(@Body() body: SaveCustomDeviceDto, @Req() req: AuthenticatedRequest): Promise<CustomDeviceDto> {
    return this.devices.create('http', body, auditActorOf(req.user));
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Change an HTTP device',
    description: 'Takes effect at once, also for flows that are waiting for it.',
    operationId: 'httpDevicesUpdateOne',
  })
  @ApiResponse({ status: 200, type: CustomDeviceDto })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  updateOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveCustomDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceDto> {
    return this.devices.update('http', id, body, auditActorOf(req.user));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an HTTP device', operationId: 'httpDevicesDeleteOne' })
  @ApiResponse({ status: 204, description: 'Deleted. Flows that use it keep their nodes.' })
  @ApiResponse(NOT_FOUND)
  deleteOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<void> {
    return this.devices.remove(id, auditActorOf(req.user), 'http');
  }

  @Post('test/connection')
  @HttpCode(200)
  @ApiOperation({ summary: 'Try a connection of an HTTP device', operationId: 'httpDevicesTestConnection' })
  @ApiResponse({ status: 200, type: CustomDeviceConnectionTestDto })
  @ApiResponse(INVALID)
  testConnection(@Body() body: TestCustomDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    return this.trials.connection('http', body);
  }

  @Post('test/state')
  @HttpCode(200)
  @ApiOperation({ summary: 'Read one state of an HTTP device now', operationId: 'httpDevicesTestState' })
  @ApiResponse({ status: 200, type: CustomDeviceStateTestDto })
  @ApiResponse(INVALID)
  testState(@Body() body: TestCustomDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    return this.trials.state('http', body);
  }

  @Post('test/action')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run one action of an HTTP device',
    description: 'It really happens, once, and is written to the audit log.',
    operationId: 'httpDevicesTestAction',
  })
  @ApiResponse({ status: 200, type: CustomDeviceActionTestDto })
  @ApiResponse(INVALID)
  testAction(
    @Body() body: TestCustomDeviceActionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceActionTestDto> {
    return this.trials.action('http', body, auditActorOf(req.user));
  }
}
