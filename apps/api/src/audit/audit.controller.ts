import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Query,
  StreamableFile,
  ValidationPipe,
} from '@nestjs/common';
import { Auth } from '@attraccess/plugins-backend-sdk';
import {
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { PIN_PHOTO_CAMERAS, type PinPhotoCamera } from '@attraccess/application-models';
import { AuditQueryService } from './audit-query.service';
import { AuditQueryDto } from './dto/audit-query.dto';
import { AuditMetaDto, AuditPageDto } from './dto/audit-response.dto';
import { AuditPhotosService } from './photos/audit-photos.service';

@ApiTags('Audit')
@ApiExtraModels(AuditQueryDto)
@Controller('admin/audit-log')
export class AuditController {
  constructor(
    private readonly audit: AuditQueryService,
    private readonly photos: AuditPhotosService,
  ) {}

  @Get('meta')
  @Auth('system.audit.read')
  @ApiOkResponse({ type: AuditMetaDto })
  meta(): AuditMetaDto {
    return this.audit.meta();
  }

  @Get()
  @Auth('system.audit.read')
  @ApiQuery({ type: AuditQueryDto })
  @ApiOkResponse({ type: AuditPageDto })
  async list(@Query() input: unknown): Promise<AuditPageDto> {
    // The unknown parameter bypasses global DTO stripping; reject unknown filters here.
    const query = await new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }).transform(
      input,
      { type: 'query', metatype: AuditQueryDto },
    );
    if (query.from && query.to && new Date(query.from) > new Date(query.to))
      throw new BadRequestException('Invalid audit time range');
    return this.audit.list(query);
  }

  @Get('photos/:operationId/:camera')
  @Auth('system.audit.read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Get a photo an iPad took after a wrong PIN', operationId: 'auditPhotoGet' })
  @ApiParam({ name: 'operationId', type: String })
  @ApiParam({ name: 'camera', enum: PIN_PHOTO_CAMERAS })
  @ApiProduces('image/jpeg')
  @ApiOkResponse({ content: { 'image/jpeg': { schema: { type: 'string', format: 'binary' } } } })
  @ApiNotFoundResponse({ description: 'There is no such photo (any more)' })
  async photo(
    @Param('operationId', new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND })) operationId: string,
    @Param('camera', new ParseEnumPipe(PIN_PHOTO_CAMERAS, { errorHttpStatusCode: HttpStatus.NOT_FOUND }))
    camera: PinPhotoCamera,
  ): Promise<StreamableFile> {
    return new StreamableFile(await this.photos.read(operationId.toLowerCase(), camera), { type: 'image/jpeg' });
  }
}
