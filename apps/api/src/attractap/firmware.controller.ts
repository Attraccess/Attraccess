import { Controller, Get, Inject, Param, Logger, Res } from '@nestjs/common';
import { Auth } from '@attraccess/plugins-backend-sdk';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AttractapFirmwareService } from './firmware.service';
import { AttractapFirmware } from './dtos/firmware.dto';
import { Response } from 'express';
import type { ReadStream } from 'fs';
import { sendFileStream } from '../common/net/send-file-stream';
import { AttractapGateway } from './websockets/websocket.gateway';
import { RequiresLicense } from '../license/require-license.decorator';
import { LicenseModuleType } from '../license/license.service';

@ApiTags('Attractap')
@Controller('attractap/firmwares')
export class AttractapFirmwareController {
  private readonly logger = new Logger(AttractapFirmwareController.name);

  public constructor(
    @Inject(AttractapFirmwareService)
    private readonly attractapFirmwareService: AttractapFirmwareService,
    @Inject(AttractapGateway)
    private readonly attractapGateway: AttractapGateway,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get all firmwares', operationId: 'getFirmwares' })
  @ApiResponse({
    status: 200,
    description: 'Firmwares fetched successfully',
    type: [AttractapFirmware],
  })
  @Auth('system.settings.manage')
  @RequiresLicense(LicenseModuleType.ATTRACTAP)
  async getFirmwares(): Promise<AttractapFirmware[]> {
    this.logger.debug('GET /attractap/firmwares - Fetching all firmwares');
    const firmwares = await this.attractapFirmwareService.getFirmwares();
    this.logger.debug(`Returning ${firmwares.length} firmwares`);
    return firmwares;
  }

  @Get('/:firmwareName/variants/:variantName')
  @ApiOperation({ summary: 'Download OTA firmware by name and variant', operationId: 'downloadFirmwareBinary' })
  @ApiResponse({ status: 200, description: 'Firmware streamed successfully', type: String })
  async downloadFirmwareBinary(
    @Param('firmwareName') firmwareName: string,
    @Param('variantName') variantName: string,
    @Res() res: Response,
  ): Promise<void> {
    this.logger.debug(
      `GET /attractap/firmwares/${firmwareName}/variants/${variantName} - Streaming OTA firmware binary`,
    );

    try {
      const { stream, size, filename } = this.attractapFirmwareService.getOtaFile(firmwareName, variantName);

      this.sendFirmware(res, stream, size, filename);
    } catch (err) {
      const e = err as Error;
      this.logger.error(`Error serving OTA firmware: ${e.message}`, e.stack);
      res.status(404).send('Firmware binary not found');
    }
  }

  @Get('/:firmwareName/variants/:variantName/:filename')
  @ApiOperation({ summary: 'Get a firmware by name and variant', operationId: 'getFirmwareBinary' })
  @ApiResponse({
    status: 200,
    description: 'Firmware fetched successfully',
    type: String,
  })
  async getFirmwareBinary(
    @Param('firmwareName') firmwareName: string,
    @Param('variantName') variantName: string,
    @Param('filename') filename: string,
    @Res() res: Response,
  ): Promise<void> {
    this.logger.debug(
      `GET /attractap/firmwares/${firmwareName}/variants/${variantName}/${filename} - Fetching firmware binary`,
    );
    this.logger.debug(`Parameters: firmwareName=${firmwareName}, variantName=${variantName}, filename=${filename}`);

    try {
      const fileSize = this.attractapFirmwareService.getFirmwareBinarySize(firmwareName, variantName);
      const stream = this.attractapFirmwareService.getFirmwareBinaryStream(firmwareName, variantName);
      this.sendFirmware(res, stream, fileSize, 'firmware.bin');
    } catch (err) {
      this.logger.error(`Error serving firmware binary: ${err.message}`, err.stack);
      this.logger.debug(
        `Error occurred for request: firmwareName=${firmwareName}, variantName=${variantName}, filename=${filename}`,
      );
      res.status(404).send('Firmware binary not found');
    }
  }

  private sendFirmware(res: Response, stream: ReadStream, size: number, filename: string): void {
    sendFileStream(res, stream, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': size.toString(),
        Connection: 'keep-alive',
        'Cache-Control': 'no-cache',
      },
      errorMessage: 'Stream error during firmware download',
      logger: this.logger,
    });
  }
}
