import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import { MqttReplacementDto, ReplacementDeviceDto } from './device-replacement.dto';
import { MqttReplacementService } from './mqtt-replacement.service';

@ApiTags('Devices')
@Controller('devices/mqtt-replacements')
@Auth('resources.update')
export class MqttReplacementController {
  constructor(private readonly replacements: MqttReplacementService) {}

  @Get()
  @ApiOperation({
    summary: 'The MQTT devices that are probably also offered by a plugin, over the same topics',
    operationId: 'devicesGetMqttReplacements',
  })
  @ApiResponse({ status: 200, type: [MqttReplacementDto] })
  list(): Promise<MqttReplacementDto[]> {
    return this.replacements.list();
  }

  @Post(':id/keep-both')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Keep an MQTT device and the one it looks like, and do not offer to replace it again',
    operationId: 'devicesKeepBothDevices',
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 404, description: 'No such MQTT device' })
  keepBoth(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() other: ReplacementDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    return this.replacements.keepBoth(id, other, auditActorOf(req.user));
  }
}
