import { Auth, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LicenseServerSyncService } from './license-server-sync.service';
import { LicenseServerStatusDto } from './license-server-status.dto';

@ApiTags('License')
@Controller('license-server')
export class LicenseServerController {
  constructor(private readonly sync: LicenseServerSyncService) {}

  @Get('status')
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'The connection to the license server', operationId: 'getLicenseServerStatus' })
  @ApiResponse({ status: 200, type: LicenseServerStatusDto })
  status(): Promise<LicenseServerStatusDto> {
    return this.sync.getStatus();
  }

  @Post('sync')
  @HttpCode(200)
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'Sync with the license server now', operationId: 'syncLicenseServer' })
  @ApiResponse({ status: 200, description: 'The status after the sync.', type: LicenseServerStatusDto })
  @ApiResponse({ status: 503, description: 'No API node is connected to the license server, or it did not answer.' })
  @NotAnMcpTool('License administration: contacts the license server')
  syncNow(): Promise<LicenseServerStatusDto> {
    return this.sync.syncNow();
  }
}
