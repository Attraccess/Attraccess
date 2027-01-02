import { Controller, Get, Header, Post, StreamableFile } from '@nestjs/common';
import { AppService, type ApiInfo } from './app.service';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { readFileSync } from 'fs';
import { join } from 'path';

import { RequiresLicense } from '../license/require-license.decorator';

@ApiTags('System')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('/logo.png')
  @Header('Content-Type', 'image/png')
  @Header('Cache-Control', 'public, max-age=86400')
  @ApiOperation({ summary: 'Return the Attraccess logo', operationId: 'getLogo' })
  getLogo(): StreamableFile {
    return new StreamableFile(readFileSync(join(__dirname, 'assets', 'logo.png')));
  }

  @Get('/info')
  @ApiOperation({ summary: 'Return API information', operationId: 'info' })
  @ApiResponse({
    status: 200,
    description: 'API information',
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: 'Attraccess API' },
        status: { type: 'string', example: 'ok' },
        developmentLicense: {
          type: 'boolean',
          example: false,
          description:
            'True while a development (TEST) license counts in the license of this instance, which only development ' +
            'builds accept. Every page then shows a banner that it is not valid for production use.',
        },
        companionPlatforms: {
          type: 'array',
          items: { type: 'string' },
          example: ['linux', 'darwin', 'win32', 'ipados'],
          description:
            'What a Companion app may run on. An app whose platform is missing (or the whole field, on older servers) ' +
            'must not register.',
        },
      },
      required: ['name', 'status', 'developmentLicense', 'companionPlatforms'],
    },
  })
  getInfo(): Promise<ApiInfo> {
    return this.appService.getInfo();
  }

  @Post('/balena/device/reboot')
  @RequiresLicense('balena')
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'Reboot the host machine (only for balena devices)', operationId: 'rebootHost' })
  @ApiResponse({ status: 200, description: 'Host rebooted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({ status: 403, description: 'Forbidden - User does not have permission to reboot the host' })
  @NotAnMcpTool('Host lifecycle: restarts the host')
  async rebootHost() {
    await this.appService.balenaRebootHost();
    return { message: 'Host rebooted successfully' };
  }

  @Post('/balena/device/shutdown')
  @RequiresLicense('balena')
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'Shutdown the host machine (only for balena devices)', operationId: 'shutdownHost' })
  @ApiResponse({ status: 200, description: 'Host shutdown successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - User is not authenticated' })
  @ApiResponse({ status: 403, description: 'Forbidden - User does not have permission to shutdown the host' })
  @NotAnMcpTool('Host lifecycle: shuts the host down')
  async shutdownHost() {
    await this.appService.balenaShutdownHost();
    return { message: 'Host shutdown successfully' };
  }
}
