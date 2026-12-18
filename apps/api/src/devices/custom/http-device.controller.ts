import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { INVALID, NOT_FOUND } from './controller-responses';
import { HttpDeviceService } from './http-device.service';
import { HttpDeviceDto, SaveHttpDeviceDto } from './dto/http-device.dto';
import { TestHttpDeviceConnectionDto, TestHttpDeviceStateDto } from './dto/http-trial.dto';
import {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
} from './dto/trial.dto';
import { HttpDeviceTrialService } from './trial/http-device-trial.service';

/** HTTP devices: connections, states and actions over HTTP; no events and no availability. */
@ApiTags('Devices')
@Controller('devices/http')
@Auth('resources.update')
export class HttpDeviceController {
  constructor(
    private readonly devices: HttpDeviceService,
    private readonly trials: HttpDeviceTrialService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'All HTTP devices', operationId: 'httpDevicesGetAll' })
  @ApiResponse({ status: 200, type: HttpDeviceDto, isArray: true })
  getAll(): Promise<HttpDeviceDto[]> {
    return this.devices.list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'One HTTP device', operationId: 'httpDevicesGetOneById' })
  @ApiResponse({ status: 200, type: HttpDeviceDto })
  @ApiResponse(NOT_FOUND)
  getOneById(@Param('id', ParseUUIDPipe) id: string): Promise<HttpDeviceDto> {
    return this.devices.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Define an HTTP device', operationId: 'httpDevicesCreateOne' })
  @ApiResponse({ status: 201, type: HttpDeviceDto })
  @ApiResponse(INVALID)
  createOne(@Body() body: SaveHttpDeviceDto, @Req() req: AuthenticatedRequest): Promise<HttpDeviceDto> {
    return this.devices.create(body.name, body.definition, auditActorOf(req.user));
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Change an HTTP device',
    description: 'Takes effect at once, also for flows that are waiting for it.',
    operationId: 'httpDevicesUpdateOne',
  })
  @ApiResponse({ status: 200, type: HttpDeviceDto })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  updateOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveHttpDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<HttpDeviceDto> {
    return this.devices.update(id, body.name, body.definition, auditActorOf(req.user));
  }

  @Post('test/connection')
  @HttpCode(200)
  @ApiOperation({ summary: 'Try a connection of an HTTP device', operationId: 'httpDevicesTestConnection' })
  @ApiResponse({ status: 200, type: CustomDeviceConnectionTestDto })
  @ApiResponse(INVALID)
  testConnection(@Body() body: TestHttpDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    return this.trials.connection(body);
  }

  @Post('test/state')
  @HttpCode(200)
  @ApiOperation({ summary: 'Read one state of an HTTP device now', operationId: 'httpDevicesTestState' })
  @ApiResponse({ status: 200, type: CustomDeviceStateTestDto })
  @ApiResponse(INVALID)
  testState(@Body() body: TestHttpDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    return this.trials.state(body);
  }

  @Post('test/action')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run one action of an HTTP device',
    description:
      'It really happens, once, and is written to the audit log. An action of a lock is refused unless `confirmed` is true.',
    operationId: 'httpDevicesTestAction',
  })
  @ApiResponse({ status: 200, type: CustomDeviceActionTestDto })
  @ApiResponse(INVALID)
  testAction(
    @Body() body: TestCustomDeviceActionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceActionTestDto> {
    return this.trials.action(body, auditActorOf(req.user));
  }
}
