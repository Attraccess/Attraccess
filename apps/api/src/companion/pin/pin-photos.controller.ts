import { AUDIT_PHOTO_MAX_BYTES } from '@attraccess/application-models';
import {
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  PayloadTooLargeException,
  Post,
  Req,
  RequestTimeoutException,
  Res,
  UnsupportedMediaTypeException,
  UseGuards,
} from '@nestjs/common';
import { ApiConsumes, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { PinPhotoRateLimitGuard } from './pin-photo-rate-limit.guard';
import { PinPhotosService } from './pin-photos.service';

export const UPLOAD_TOKEN_HEADER = 'x-upload-token';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const BODY_TIMEOUT_MS = 60_000;

/** No sign-in: the token allows one photo, and the app got it on its signed-in connection. */
@ApiTags('Companion')
@Controller('companion/pin-photos')
@UseGuards(PinPhotoRateLimitGuard)
export class PinPhotosController {
  constructor(private readonly photos: PinPhotosService) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({ summary: 'Upload a photo an iPad took after a wrong PIN', operationId: 'uploadPinPhoto' })
  @ApiConsumes('image/jpeg')
  @ApiHeader({ name: UPLOAD_TOKEN_HEADER, required: true })
  @ApiResponse({ status: 204, description: 'Stored, now or by an earlier upload with this token' })
  @ApiResponse({ status: 404, description: 'Unknown or expired token' })
  @ApiResponse({ status: 410, description: 'Photos were switched off meanwhile' })
  async upload(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Headers(UPLOAD_TOKEN_HEADER) token?: string,
  ): Promise<void> {
    // Whatever is refused below is refused without its body: the connection cannot be used for anything else then.
    response.setHeader('Connection', 'close');
    if (!token || !TOKEN.test(token)) throw new NotFoundException('This upload is not allowed (any more)');
    const upload = await this.photos.admit(token);
    if (upload.isStored) return;
    if (!request.is('image/jpeg')) throw new UnsupportedMediaTypeException('Only JPEG images are accepted');
    if (Number(request.headers['content-length'] ?? 0) > AUDIT_PHOTO_MAX_BYTES) throw new PayloadTooLargeException();
    await this.photos.receive(upload, await readBody(request));
  }
}

/** Stops reading at the first byte too many. */
function readBody(request: Request): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const refuse = (error: Error) => {
      clearTimeout(timer);
      request.off('data', take).pause();
      reject(error);
    };
    const take = (chunk: Buffer) => {
      size += chunk.length;
      if (size > AUDIT_PHOTO_MAX_BYTES) refuse(new PayloadTooLargeException());
      else chunks.push(chunk);
    };
    const timer = setTimeout(() => refuse(new RequestTimeoutException()), BODY_TIMEOUT_MS);
    request.on('data', take);
    request.once('end', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    request.once('error', refuse);
    request.once('aborted', () => refuse(new RequestTimeoutException('The upload was cut off')));
  });
}
