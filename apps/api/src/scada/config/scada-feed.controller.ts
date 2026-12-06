import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { LicenseModuleType } from '../../license/license.service';
import { RequiresLicense } from '../../license/require-license.decorator';
import { ScadaFeedDto, ScadaFeedStatusDto, UpdateScadaFeedDto } from './dtos/scada-feed.dto';
import { ScadaFeedSettingsService } from './scada-feed-settings.service';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../../license/license-refused.exception';

/** The Sparkplug B feed of an MQTT server, for those who may manage MQTT servers. */
@ApiTags('SCADA')
@Auth('resources.update')
@RequiresLicense(LicenseModuleType.SCADA)
@Controller('mqtt/servers/:serverId/scada')
export class ScadaFeedController {
  constructor(private readonly feeds: ScadaFeedSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get the SCADA feed settings of an MQTT server', operationId: 'scadaFeedGet' })
  @ApiResponse({ status: 200, type: ScadaFeedDto })
  @ApiResponse({ status: 403, description: LICENSE_REFUSAL_RESPONSE_DESCRIPTION })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  get(@Param('serverId', ParseIntPipe) serverId: number): Promise<ScadaFeedDto> {
    return this.feeds.get(serverId);
  }

  @Put()
  @ApiOperation({ summary: 'Change the SCADA feed settings of an MQTT server', operationId: 'scadaFeedUpdate' })
  @ApiResponse({ status: 200, type: ScadaFeedDto })
  @ApiResponse({ status: 400, description: 'Invalid settings' })
  @ApiResponse({ status: 403, description: LICENSE_REFUSAL_RESPONSE_DESCRIPTION })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  @ApiResponse({ status: 409, description: 'Another enabled feed uses this node or MQTT client ID on the same broker' })
  update(
    @Param('serverId', ParseIntPipe) serverId: number,
    @Body() dto: UpdateScadaFeedDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ScadaFeedDto> {
    return this.feeds.update(serverId, dto, auditActorOf(req.user));
  }

  @Get('status')
  @ApiOperation({ summary: 'Get the state of the SCADA feed', operationId: 'scadaFeedStatus' })
  @ApiResponse({ status: 200, type: ScadaFeedStatusDto })
  @ApiResponse({ status: 403, description: LICENSE_REFUSAL_RESPONSE_DESCRIPTION })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  status(@Param('serverId', ParseIntPipe) serverId: number): Promise<ScadaFeedStatusDto> {
    return this.feeds.status(serverId);
  }

  @Post('rebirth')
  @HttpCode(202)
  @ApiOperation({ summary: 'Send the birth certificates of the SCADA feed again', operationId: 'scadaFeedRebirth' })
  @ApiResponse({ status: 202, description: 'The publishing instance was asked for a rebirth' })
  @ApiResponse({ status: 403, description: LICENSE_REFUSAL_RESPONSE_DESCRIPTION })
  @ApiResponse({ status: 409, description: 'The feed is disabled' })
  rebirth(@Param('serverId', ParseIntPipe) serverId: number): Promise<void> {
    return this.feeds.rebirth(serverId);
  }

  @Post('pseudonym-secret')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Regenerate the secret behind the pseudonyms: every user gets a new pseudonym',
    operationId: 'scadaFeedRegeneratePseudonymSecret',
  })
  @ApiResponse({ status: 204, description: 'The secret was regenerated' })
  @ApiResponse({ status: 403, description: LICENSE_REFUSAL_RESPONSE_DESCRIPTION })
  @ApiResponse({ status: 404, description: 'MQTT server not found' })
  regeneratePseudonymSecret(
    @Param('serverId', ParseIntPipe) serverId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    return this.feeds.regeneratePseudonymSecret(serverId, auditActorOf(req.user));
  }
}
