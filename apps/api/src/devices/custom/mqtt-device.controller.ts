import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { INVALID, NOT_FOUND } from './controller-responses';
import { MqttDeviceService } from './mqtt-device.service';
import { DiscoverMqttDevicesDto, DiscoveredDevicesDto } from './dto/discovery.dto';
import { MqttDeviceDto, SaveMqttDeviceDto } from './dto/mqtt-device.dto';
import { TestMqttDeviceConnectionDto, TestMqttDeviceEventDto, TestMqttDeviceStateDto } from './dto/mqtt-trial.dto';
import {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceEventTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
} from './dto/trial.dto';
import { MqttDeviceDiscoveryService } from './discovery/mqtt-device-discovery.service';
import { MqttDeviceTrialService } from './trial/mqtt-device-trial.service';

/** MQTT devices: one MQTT server, MQTT states, events, availability and actions. */
@ApiTags('Devices')
@Controller('devices/mqtt')
@Auth('resources.update')
export class MqttDeviceController {
  constructor(
    private readonly devices: MqttDeviceService,
    private readonly trials: MqttDeviceTrialService,
    private readonly discovery: MqttDeviceDiscoveryService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'All MQTT devices', operationId: 'mqttDevicesGetAll' })
  @ApiResponse({ status: 200, type: MqttDeviceDto, isArray: true })
  getAll(): Promise<MqttDeviceDto[]> {
    return this.devices.list();
  }

  @Get(':id')
  @ApiOperation({ summary: 'One MQTT device', operationId: 'mqttDevicesGetOneById' })
  @ApiResponse({ status: 200, type: MqttDeviceDto })
  @ApiResponse(NOT_FOUND)
  getOneById(@Param('id', ParseUUIDPipe) id: string): Promise<MqttDeviceDto> {
    return this.devices.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Define an MQTT device', operationId: 'mqttDevicesCreateOne' })
  @ApiResponse({ status: 201, type: MqttDeviceDto })
  @ApiResponse(INVALID)
  createOne(@Body() body: SaveMqttDeviceDto, @Req() req: AuthenticatedRequest): Promise<MqttDeviceDto> {
    return this.devices.create(body.name, body.definition, auditActorOf(req.user));
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Change an MQTT device',
    description: 'Takes effect at once, also for flows that are waiting for it.',
    operationId: 'mqttDevicesUpdateOne',
  })
  @ApiResponse({ status: 200, type: MqttDeviceDto })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  updateOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveMqttDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<MqttDeviceDto> {
    return this.devices.update(id, body.name, body.definition, auditActorOf(req.user));
  }

  @Post('test/connection')
  @HttpCode(200)
  @ApiOperation({ summary: 'Try a connection of an MQTT device', operationId: 'mqttDevicesTestConnection' })
  @ApiResponse({ status: 200, type: CustomDeviceConnectionTestDto })
  @ApiResponse(INVALID)
  testConnection(@Body() body: TestMqttDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    return this.trials.connection(body);
  }

  @Post('test/state')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Read one state of an MQTT device now',
    description: 'It waits for the next message; one the broker keeps comes at once.',
    operationId: 'mqttDevicesTestState',
  })
  @ApiResponse({ status: 200, type: CustomDeviceStateTestDto })
  @ApiResponse(INVALID)
  testState(@Body() body: TestMqttDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    return this.trials.state(body);
  }

  @Post('test/action')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run one action of an MQTT device',
    description:
      'It really happens, once, and is written to the audit log. An action of a lock is refused unless `confirmed` is true.',
    operationId: 'mqttDevicesTestAction',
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
  @ApiOperation({ summary: 'Wait for one event of an MQTT device', operationId: 'mqttDevicesTestEvent' })
  @ApiResponse({ status: 200, type: CustomDeviceEventTestDto })
  @ApiResponse(INVALID)
  testEvent(@Body() body: TestMqttDeviceEventDto): Promise<CustomDeviceEventTestDto> {
    return this.trials.event(body);
  }

  @Post('discover')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Find devices that announce themselves over MQTT for Home Assistant, on every MQTT server',
    description:
      'Listens for a few seconds on all servers at once. A server that is not connected is told in `servers` and does not stop the others. Nothing is added; each definition can be sent to `POST /devices/mqtt`.',
    operationId: 'mqttDevicesDiscover',
  })
  @ApiResponse({ status: 200, type: DiscoveredDevicesDto })
  discover(@Body() body: DiscoverMqttDevicesDto): Promise<DiscoveredDevicesDto> {
    return this.discovery.discover(body);
  }
}
