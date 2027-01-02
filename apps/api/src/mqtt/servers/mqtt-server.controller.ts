import { Controller, Get, HttpCode, Post, Put, Delete, Body, Param, ParseIntPipe, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiExtraModels, getSchemaPath } from '@nestjs/swagger';
import { MqttClientIds } from '../mqtt-client-ids';
import { MqttServerService } from './mqtt-server.service';
import { MqttServerDto, toMqttServerDto } from './dtos/mqtt-server-response.dto';
import {
  CreateMqttServerDto,
  MqttConnectionTestResultDto,
  MqttRunningServersDto,
  MqttServerConnectionStatusDto,
  TestMqttConnectionDto,
  UpdateMqttServerDto,
} from './dtos/mqtt-server.dto';
import { MqttConnectionTestService } from './mqtt-connection-test.service';
import { MqttServerStatusService } from './mqtt-server-status.service';
import { Auth, AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { auditActorOf } from '../../audit/recorder/audit-event';

@ApiTags('MQTT')
@Auth('resources.update')
@ApiExtraModels(MqttServerConnectionStatusDto)
@Controller('mqtt/servers')
export class MqttServerController {
  constructor(
    private readonly mqttServerService: MqttServerService,
    private readonly statusService: MqttServerStatusService,
    private readonly connectionTest: MqttConnectionTestService,
    private readonly clientIds: MqttClientIds,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get all MQTT servers', operationId: 'mqttServersGetAll' })
  @ApiResponse({
    status: 200,
    description: 'Returns all MQTT servers',
    type: [MqttServerDto],
  })
  async getAll(): Promise<MqttServerDto[]> {
    return (await this.mqttServerService.findAll()).map(toMqttServerDto);
  }

  @Get('status')
  @ApiOperation({
    summary: 'Get the live connection state of every MQTT server',
    description: 'Over all API instances; the worst state wins. Servers nothing subscribes to are not in use.',
    operationId: 'mqttServersGetStatus',
  })
  @ApiResponse({
    status: 200,
    description: 'The state of each server, keyed by server ID',
    schema: { type: 'object', additionalProperties: { $ref: getSchemaPath(MqttServerConnectionStatusDto) } },
  })
  async getStatus(): Promise<Record<string, MqttServerConnectionStatusDto>> {
    return this.statusService.statuses();
  }

  @Get('running-servers')
  @ApiOperation({
    summary: 'Get the names of the running API servers',
    description: 'The names the client ID modes per_server and with_server_name use.',
    operationId: 'mqttServersGetRunningServers',
  })
  @ApiResponse({ status: 200, description: 'The names, the answering server first', type: MqttRunningServersDto })
  async getRunningServers(): Promise<MqttRunningServersDto> {
    return { names: await this.clientIds.runningInstanceNames() };
  }

  @Post('test-connection')
  @HttpCode(200)
  @NotAnMcpTool('Network probe: connects to any host and port, with a given or the saved password')
  @ApiOperation({
    summary: 'Test MQTT connection settings, saved or not, step by step',
    description:
      'DNS, TCP, TLS, login. A failed test is a normal answer with ok false. Nothing is stored or audited and the ' +
      "server's shared connection is not touched. The saved password of serverId is only sent when host, port and " +
      'TLS settings are the saved ones; otherwise the login step fails without sending it.',
    operationId: 'mqttServersTestConnection',
  })
  @ApiResponse({ status: 200, description: 'The steps and the one that failed', type: MqttConnectionTestResultDto })
  @ApiResponse({ status: 404, description: 'The given server ID does not exist' })
  @ApiResponse({
    status: 429,
    description: 'Other connection tests on this instance are resolving host names; test again in a few seconds',
  })
  async testConnection(@Body() dto: TestMqttConnectionDto): Promise<MqttConnectionTestResultDto> {
    return this.connectionTest.test(dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get MQTT server by ID', operationId: 'mqttServersGetOneById' })
  @ApiResponse({
    status: 200,
    description: 'Returns the MQTT server with the specified ID',
    type: MqttServerDto,
  })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  async getOneById(@Param('id', ParseIntPipe) id: number): Promise<MqttServerDto> {
    return toMqttServerDto(await this.mqttServerService.findOne(id));
  }

  @Post()
  @ApiOperation({ summary: 'Create new MQTT server', operationId: 'mqttServersCreateOne' })
  @ApiResponse({
    status: 201,
    description: 'MQTT server created successfully',
    type: MqttServerDto,
  })
  async createOne(
    @Body() createMqttServerDto: CreateMqttServerDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<MqttServerDto> {
    return toMqttServerDto(await this.mqttServerService.create(createMqttServerDto, auditActorOf(req.user)));
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update MQTT server', operationId: 'mqttServersUpdateOne' })
  @ApiResponse({
    status: 200,
    description: 'MQTT server updated successfully',
    type: MqttServerDto,
  })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  @ApiResponse({
    status: 409,
    description: 'The edit would make the SCADA feed of this server collide with the feed of another server',
  })
  async updateOne(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateMqttServerDto: UpdateMqttServerDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<MqttServerDto> {
    return toMqttServerDto(await this.mqttServerService.update(id, updateMqttServerDto, auditActorOf(req.user)));
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete MQTT server', operationId: 'mqttServersDeleteOne' })
  @ApiResponse({ status: 200, description: 'MQTT server deleted successfully' })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  @ApiResponse({ status: 409, description: 'HTTP and MQTT devices use this server; the message names them' })
  async deleteOne(@Param('id', ParseIntPipe) id: number, @Req() req: AuthenticatedRequest): Promise<void> {
    await this.mqttServerService.remove(id, auditActorOf(req.user));
  }
}
