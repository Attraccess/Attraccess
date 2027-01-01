import { Auth, AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../audit/recorder/audit-event';
import { LicenseModuleDto, UpdateLicenseModuleDto } from './dtos/license-module.dto';
import { LicenseModulesService } from './license-modules.service';

@ApiTags('License')
@Controller('license-modules')
export class LicenseModulesController {
  constructor(private readonly licenseModules: LicenseModulesService) {}

  @Get()
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'List the licensed modules and their switches', operationId: 'listLicenseModules' })
  @ApiResponse({ status: 200, description: 'The modules the license grants.', type: [LicenseModuleDto] })
  list(): Promise<LicenseModuleDto[]> {
    return this.licenseModules.list();
  }

  @Put(':module')
  @Auth('system.settings.manage')
  @NotAnMcpTool('License administration: changes what everyone can use and may restart the API process')
  @ApiOperation({ summary: 'Switch a licensed module on or off', operationId: 'setLicenseModuleEnabled' })
  @ApiResponse({ status: 200, description: 'The modules after the change.', type: [LicenseModuleDto] })
  @ApiResponse({ status: 404, description: 'The license does not grant this module.' })
  setEnabled(
    @Param('module') module: string,
    @Body() body: UpdateLicenseModuleDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<LicenseModuleDto[]> {
    return this.licenseModules.setEnabled(module, body.enabled, auditActorOf(req.user));
  }
}
