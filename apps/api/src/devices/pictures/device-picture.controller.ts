import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import type { FileUpload } from '../../common/types/file-upload.types';
import { singleFileUploadLimits } from '../../config/storage.config';
import { DevicePictureUploadService } from './device-picture-upload.service';
import { DevicePictureDto, DevicePictureQueryDto } from './device-picture.dto';
import { DevicePictureService } from './device-picture.service';

@ApiTags('Devices')
@Controller('devices')
@Auth('resources.update')
export class DevicePictureController {
  constructor(
    private readonly pictures: DevicePictureService,
    private readonly uploads: DevicePictureUploadService,
  ) {}

  @Get('pictures')
  @ApiOperation({
    summary: 'The pictures of a device or a found device, as far as they are stored',
    description: 'Asks nobody: for pages that wait for a picture that is being fetched.',
    operationId: 'devicesGetPicture',
  })
  @ApiResponse({ status: 200, type: DevicePictureDto })
  get(@Query() { provider, deviceId, product, logo }: DevicePictureQueryDto): Promise<DevicePictureDto> {
    return this.pictures.view({ provider, deviceId, picture: { product, logo } }, { fetch: false });
  }

  @Put(':provider/:deviceId/picture')
  @HttpCode(204)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } },
  })
  @UseInterceptors(FileInterceptor('file', { limits: singleFileUploadLimits() }))
  @ApiOperation({
    summary: 'Upload or replace the picture of one device',
    description: 'JPEG, PNG or WebP. It is stored small and without metadata.',
    operationId: 'devicesUploadPicture',
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'The file is not a picture that can be used' })
  @ApiResponse({ status: 404, description: 'There is no such device' })
  async upload(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file?: FileUpload,
  ): Promise<void> {
    await this.uploads.upload({ provider, deviceId }, file, auditActorOf(req.user));
  }

  @Delete(':provider/:deviceId/picture')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove the uploaded picture of a device', operationId: 'devicesRemovePicture' })
  @ApiResponse({ status: 204 })
  async remove(
    @Param('provider') provider: string,
    @Param('deviceId') deviceId: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.uploads.remove({ provider, deviceId }, auditActorOf(req.user));
  }
}
