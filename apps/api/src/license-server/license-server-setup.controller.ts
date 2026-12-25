import { NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LicenseServerSetupStatusDto } from './license-server-setup.dto';
import { LicenseServerSetupService } from './license-server-setup.service';

@ApiTags('License')
@Controller('license-server/first-time-setup')
export class LicenseServerSetupController {
  constructor(private readonly setup: LicenseServerSetupService) {}

  @Get()
  @ApiOperation({
    summary: 'The connection to the license server during the first-time setup',
    operationId: 'getFirstTimeSetupLicenseServer',
    description: 'Unauthenticated. Only while no account exists.',
  })
  @ApiResponse({ status: 200, type: LicenseServerSetupStatusDto })
  @ApiResponse({ status: 403, description: 'First-time setup is not available.' })
  @NotAnMcpTool('First-time setup: works only before the first account exists')
  setupStatus(): Promise<LicenseServerSetupStatusDto> {
    return this.setup.getStatus();
  }

  @Post('check')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Ask the license server for a license during the first-time setup',
    operationId: 'checkFirstTimeSetupLicense',
    description:
      'Unauthenticated. Only while no account exists. Each API node contacts the license server at most once every 10 ' +
      'seconds; a request before that returns the current state.',
  })
  @ApiResponse({ status: 200, description: 'The state after the check.', type: LicenseServerSetupStatusDto })
  @ApiResponse({ status: 403, description: 'First-time setup is not available.' })
  @NotAnMcpTool('First-time setup: works only before the first account exists')
  setupCheck(): Promise<LicenseServerSetupStatusDto> {
    return this.setup.check();
  }
}
