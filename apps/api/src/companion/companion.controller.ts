import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Delete,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Req,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Response } from 'express';
import { finished } from 'stream';
import { CompanionService } from './companion.service';
import { CompanionGateway } from './companion.gateway';
import { CompanionGatewayService } from './companion-gateway.service';
import { CompanionDeviceDetailDto, CompanionDeviceDto, toCompanionDeviceDto } from './dtos/companion-device.dto';
import { UpdateCompanionDeviceDto } from './dtos/update-companion-device.dto';
import { CompanionManifestDto } from './dtos/companion.dto';
import { MetricsService } from '../metrics/metrics.service';
import { ResourceListVisibilityService } from '../resources/visibility/resource-list-visibility.service';

/** A fixed reply of this public route: plain text the browser may not reinterpret, never request data. */
function sendPlainText(res: Response, status: number, message: string): void {
  // A stream error can come after the download headers were set: this reply is not the binary.
  res.removeHeader('Content-Disposition');
  res.status(status).type('text/plain').set('X-Content-Type-Options', 'nosniff').send(message);
}

@ApiTags('Companion')
@Controller('companion')
export class CompanionDownloadController {
  private readonly logger = new Logger(CompanionDownloadController.name);

  public constructor(
    @Inject(CompanionService) private readonly service: CompanionService,
    @Inject(MetricsService) private readonly metrics: MetricsService,
  ) {}

  @Get('versions')
  @Auth('system.settings.manage')
  @ApiOperation({ summary: 'Get companion app manifest', operationId: 'getCompanionVersions' })
  @ApiResponse({ status: 200, type: CompanionManifestDto })
  @ApiResponse({ status: 404, description: 'No companion manifest available' })
  getVersions(): CompanionManifestDto {
    const manifest = this.service.getManifest();
    if (!manifest) {
      throw new NotFoundException('No companion manifest available');
    }
    return manifest;
  }

  @Get('download/:platform/:arch')
  // ponytail: intentionally public — companion app fetches its own update binary without a user session
  @ApiOperation({ summary: 'Download companion app binary', operationId: 'downloadCompanionBinary' })
  @ApiParam({ name: 'platform', example: 'linux' })
  @ApiParam({ name: 'arch', example: 'x64' })
  @ApiResponse({ status: 200, description: 'Binary stream' })
  @ApiResponse({ status: 404, description: 'Platform/arch not found' })
  async downloadBinary(
    @Param('platform') platform: string,
    @Param('arch') arch: string,
    @Res() res: Response,
  ): Promise<void> {
    // Normalise to known label values before writing to Prometheus — raw URL
    // params would let unauthenticated callers inflate cardinality unboundedly.
    const safePlatform = ['linux', 'darwin', 'win32'].includes(platform) ? platform : 'unknown';
    const safeArch = ['x64', 'arm64'].includes(arch) ? arch : 'unknown';
    try {
      const { stream, size, filename } = this.service.getBinaryStream(platform, arch);

      res.set({
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': size.toString(),
        'Cache-Control': 'no-cache',
      });

      stream.on('error', (err) => {
        this.logger.error(`Stream error: ${err.message}`, err.stack);
        this.metrics.companionDownloadsTotal.inc({ platform: safePlatform, arch: safeArch, status: 'error' });
        // After the headers, only a cut connection tells the client that the rest will not come.
        if (res.headersSent) res.destroy();
        else sendPlainText(res, 500, 'Stream error during download');
      });
      // pipe() leaves the file open when the client goes away. finished() also covers one that already left.
      finished(res, () => stream.destroy());

      this.metrics.companionDownloadsTotal.inc({ platform: safePlatform, arch: safeArch, status: 'success' });
      stream.pipe(res);
    } catch (err) {
      if (err instanceof NotFoundException) {
        this.metrics.companionDownloadsTotal.inc({ platform: safePlatform, arch: safeArch, status: 'not_found' });
        // The reason names the requested platform and arch; only the normalised labels reach the log.
        this.logger.debug(`No companion binary for platform=${safePlatform} arch=${safeArch}`);
        sendPlainText(res, 404, 'Companion binary not found');
        return;
      }
      this.logger.error(`Error serving companion binary: ${(err as Error).message}`);
      this.metrics.companionDownloadsTotal.inc({ platform: safePlatform, arch: safeArch, status: 'error' });
      sendPlainText(res, 500, 'Internal server error');
    }
  }
}

@ApiTags('Companion Devices')
@Controller('companion-devices')
@UseInterceptors(ClassSerializerInterceptor)
export class CompanionController {
  public constructor(
    @Inject(CompanionService) private readonly service: CompanionService,
    @Inject(CompanionGateway) private readonly gateway: CompanionGateway,
    @Inject(CompanionGatewayService) private readonly gatewayService: CompanionGatewayService,
    private readonly listVisibility: ResourceListVisibilityService,
  ) {}

  @Get()
  @Auth('resources.update')
  @ApiOperation({ summary: 'List all registered companion devices', operationId: 'listCompanionDevices' })
  @ApiResponse({ status: 200, type: [CompanionDeviceDto] })
  async list(): Promise<CompanionDeviceDto[]> {
    return (await this.service.findAll()).map(toCompanionDeviceDto);
  }

  @Get(':id')
  @Auth('resources.update')
  @ApiOperation({ summary: 'Get a companion device', operationId: 'getCompanionDevice' })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({ status: 200, type: CompanionDeviceDetailDto })
  @ApiResponse({ status: 404 })
  async getOne(@Param('id', ParseIntPipe) id: number): Promise<CompanionDeviceDetailDto> {
    const device = await this.service.findById(id);
    if (!device) throw new NotFoundException(`Companion device ${id} not found`);

    return { ...toCompanionDeviceDto(device), connected: this.gatewayService.isConnected(id) };
  }

  @Get(':id/resources')
  @Auth()
  @ApiOperation({
    summary: 'List resources that reference this companion device',
    operationId: 'getCompanionDeviceResources',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 404 })
  async getResources(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<Array<{ id: number; name: string }>> {
    const device = await this.service.findById(id);
    if (!device) throw new NotFoundException(`Companion device ${id} not found`);

    // Machine list visibility (ATT-843): only the machines the caller may see.
    const resources = await this.gatewayService.getResourcesForDevice(id);
    const visible = new Set(
      await this.listVisibility.filterVisible(
        req.user,
        resources.map((resource) => resource.id),
      ),
    );
    return resources.filter((resource) => visible.has(resource.id));
  }

  @Patch(':id')
  @Auth('resources.update')
  @ApiOperation({
    summary: 'Change the name or the automatic sign-out of a companion device',
    operationId: 'renameCompanionDevice',
  })
  @ApiParam({ name: 'id', type: Number })
  @ApiBody({ type: UpdateCompanionDeviceDto })
  @ApiResponse({ status: 200, type: CompanionDeviceDto })
  @ApiResponse({ status: 404 })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCompanionDeviceDto,
  ): Promise<CompanionDeviceDto> {
    const device = await this.service.findById(id);
    if (!device) throw new NotFoundException(`Companion device ${id} not found`);
    const { name, autoLogoffSeconds } = dto;
    const updated = await this.service.update(id, {
      ...(name !== undefined && { name }),
      ...(autoLogoffSeconds !== undefined && { autoLogoffSeconds }),
    });
    if (updated.name !== device.name) this.gatewayService.sendDeviceRenamed(id, updated.name);
    if (updated.autoLogoffSeconds !== device.autoLogoffSeconds)
      this.gatewayService.sendAutoLogoffChanged(id, updated.autoLogoffSeconds);
    return toCompanionDeviceDto(updated);
  }

  @Delete(':id')
  @Auth('resources.delete')
  @ApiOperation({ summary: 'Delete a companion device and kick its connection', operationId: 'deleteCompanionDevice' })
  @ApiParam({ name: 'id', type: Number })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 404 })
  async remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    const device = await this.service.findById(id);
    if (!device) throw new NotFoundException(`Companion device ${id} not found`);

    this.gateway.disconnectDevice(id);
    await this.service.delete(id);
    this.gatewayService.deviceRemoved(id);
  }
}
