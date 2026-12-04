import { Auth, AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../audit/recorder/audit-event';
import { AddLicenseKeyDto, LicenseKeyDto } from './dtos/license-key.dto';
import { LicenseKeysService } from './license-keys.service';

@ApiTags('License')
@Controller('license-keys')
export class LicenseKeysController {
  constructor(private readonly licenseKeys: LicenseKeysService) {}

  @Get()
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'List the stored license keys without their text', operationId: 'listLicenseKeys' })
  @ApiResponse({ status: 200, description: 'The stored license keys.', type: [LicenseKeyDto] })
  list(): Promise<LicenseKeyDto[]> {
    return this.licenseKeys.list();
  }

  @Post()
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'Add a license key', operationId: 'addLicenseKey' })
  @ApiResponse({ status: 201, description: 'The key was verified and stored.', type: LicenseKeyDto })
  @ApiResponse({ status: 400, description: 'The key is not valid, or no further key can be stored.' })
  @ApiResponse({ status: 409, description: 'The key is already stored.' })
  @NotAnMcpTool('Secret management: takes a license key')
  add(@Body() body: AddLicenseKeyDto, @Req() req: AuthenticatedRequest): Promise<LicenseKeyDto> {
    return this.licenseKeys.add(body.key, auditActorOf(req.user));
  }

  @Delete(':id')
  @HttpCode(204)
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'Remove a license key', operationId: 'removeLicenseKey' })
  @ApiResponse({ status: 204, description: 'The key was removed.' })
  @ApiResponse({ status: 404, description: 'No key with this id is stored.' })
  @NotAnMcpTool('Secret management: removes a license key')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest): Promise<void> {
    return this.licenseKeys.remove(id, auditActorOf(req.user));
  }
}
