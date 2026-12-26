import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ReplaceDeviceDto,
  ReplacementMatchingDto,
  ReplacementOverviewDto,
  ReplacementReportDto,
} from './device-replacement.dto';
import { DeviceReplacementService } from './device-replacement.service';

@ApiTags('Devices')
@Controller('devices/:provider/:deviceId/replacement')
@Auth('resources.update')
export class DeviceReplacementController {
  constructor(private readonly replacement: DeviceReplacementService) {}

  @Get()
  @ApiOperation({
    summary: 'What stands for a device or what it stands for, with the flows still to change',
    operationId: 'devicesGetReplacement',
  })
  @ApiResponse({ status: 200, type: ReplacementOverviewDto })
  get(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReplacementOverviewDto> {
    return this.replacement.overview({ provider, deviceId }, req.user);
  }

  @Post('matching')
  @HttpCode(200)
  @ApiOperation({
    summary: 'What of this device flows use, and what of another device each probably is',
    operationId: 'devicesMatchReplacement',
  })
  @ApiResponse({ status: 200, type: ReplacementMatchingDto })
  @ApiResponse({ status: 409, description: 'One of the two devices cannot be described' })
  matching(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() body: ReplaceDeviceDto,
  ): Promise<ReplacementMatchingDto> {
    return this.replacement.matching({ provider, deviceId }, body);
  }

  @Post('preview')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Which flows would change when this device is replaced, and which cannot',
    operationId: 'devicesPreviewReplacement',
  })
  @ApiResponse({ status: 200, type: ReplacementReportDto })
  @ApiResponse({ status: 409, description: 'One of the two devices cannot be described' })
  preview(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() body: ReplaceDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReplacementReportDto> {
    return this.replacement.preview({ provider, deviceId }, body, req.user);
  }

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Replace this device by another one in every flow that allows it',
    description: 'A flow is changed as a whole or not at all, and audited. What cannot be changed stays as it is.',
    operationId: 'devicesApplyReplacement',
  })
  @ApiResponse({ status: 200, type: ReplacementReportDto })
  @ApiResponse({ status: 409, description: 'One of the two devices cannot be described' })
  apply(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Body() body: ReplaceDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReplacementReportDto> {
    return this.replacement.apply({ provider, deviceId }, body, req.user);
  }
}
