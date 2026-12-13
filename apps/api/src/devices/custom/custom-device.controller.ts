import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { CustomDeviceService } from './custom-device.service';
import { CustomDeviceDiscoveryService } from './discovery/custom-device-discovery.service';
import { CustomDeviceDto, SaveCustomDeviceDto } from './dto/custom-device.dto';
import { DiscoverCustomDevicesDto, DiscoveredDevicesDto } from './dto/discovery.dto';
import {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceEventTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
  TestCustomDeviceConnectionDto,
  TestCustomDeviceEventDto,
  TestCustomDeviceStateDto,
} from './dto/trial.dto';
import { CustomDeviceTrialService } from './trial/custom-device-trial.service';

const INVALID = {
  status: 400,
  description: 'The definition cannot be used. `issues` lists every place (`path`) that has to change and why.',
};
const NOT_FOUND = { status: 404, description: 'There is no such device' };

@ApiTags('Devices')
@Controller('devices/custom')
@Auth('resources.update')
export class CustomDeviceController {
  constructor(
    private readonly devices: CustomDeviceService,
    private readonly trials: CustomDeviceTrialService,
    private readonly discovery: CustomDeviceDiscoveryService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'All self-defined HTTP and MQTT devices', operationId: 'customDevicesGetAll' })
  @ApiResponse({ status: 200, type: CustomDeviceDto, isArray: true })
  getAll(): Promise<CustomDeviceDto[]> {
    return this.devices.list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'One self-defined device', operationId: 'customDevicesGetOneById' })
  @ApiResponse({ status: 200, type: CustomDeviceDto })
  @ApiResponse(NOT_FOUND)
  getOneById(@Param('id', ParseUUIDPipe) id: string): Promise<CustomDeviceDto> {
    return this.devices.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Define a device', operationId: 'customDevicesCreateOne' })
  @ApiResponse({ status: 201, type: CustomDeviceDto })
  @ApiResponse(INVALID)
  createOne(@Body() body: SaveCustomDeviceDto, @Req() req: AuthenticatedRequest): Promise<CustomDeviceDto> {
    return this.devices.create(body, auditActorOf(req.user));
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Change a self-defined device',
    description: 'Takes effect at once, also for flows that are waiting for it.',
    operationId: 'customDevicesUpdateOne',
  })
  @ApiResponse({ status: 200, type: CustomDeviceDto })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  updateOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveCustomDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceDto> {
    return this.devices.update(id, body, auditActorOf(req.user));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a self-defined device', operationId: 'customDevicesDeleteOne' })
  @ApiResponse({ status: 204, description: 'Deleted. Flows that use it keep their nodes.' })
  @ApiResponse(NOT_FOUND)
  deleteOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<void> {
    return this.devices.remove(id, auditActorOf(req.user));
  }

  @Post('test/connection')
  @HttpCode(200)
  @ApiOperation({ summary: 'Try a connection of a device', operationId: 'customDevicesTestConnection' })
  @ApiResponse({ status: 200, type: CustomDeviceConnectionTestDto })
  @ApiResponse(INVALID)
  testConnection(@Body() body: TestCustomDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    return this.trials.connection(body);
  }

  @Post('test/state')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Read one state of a device now',
    description: 'An MQTT state waits for the next message; one the broker keeps comes at once.',
    operationId: 'customDevicesTestState',
  })
  @ApiResponse({ status: 200, type: CustomDeviceStateTestDto })
  @ApiResponse(INVALID)
  testState(@Body() body: TestCustomDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    return this.trials.state(body);
  }

  @Post('test/action')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run one action of a device',
    description: 'It really happens, once, and is written to the audit log.',
    operationId: 'customDevicesTestAction',
  })
  @ApiResponse({ status: 200, type: CustomDeviceActionTestDto })
  @ApiResponse(INVALID)
  testAction(
    @Body() body: TestCustomDeviceActionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceActionTestDto> {
    return this.trials.action(body, auditActorOf(req.user));
  }

  @Post('test/event')
  @HttpCode(200)
  @ApiOperation({ summary: 'Wait for one event of a device', operationId: 'customDevicesTestEvent' })
  @ApiResponse({ status: 200, type: CustomDeviceEventTestDto })
  @ApiResponse(INVALID)
  testEvent(@Body() body: TestCustomDeviceEventDto): Promise<CustomDeviceEventTestDto> {
    return this.trials.event(body);
  }

  @Post('discover')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Find devices that announce themselves over MQTT for Home Assistant',
    description: 'Listens for a few seconds. Nothing is added; each definition can be sent to `POST /devices/custom`.',
    operationId: 'customDevicesDiscover',
  })
  @ApiResponse({ status: 200, type: DiscoveredDevicesDto })
  discover(@Body() body: DiscoverCustomDevicesDto): Promise<DiscoveredDevicesDto> {
    return this.discovery.discover(body);
  }
}
