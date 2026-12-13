import { Inject, Injectable, Logger } from '@nestjs/common';
import { readerImageChunk } from '../../../reader-images/reader-jpeg';
import {
  isResourceImageVariant,
  resourceImageVersion,
  ResourceReaderImagesService,
} from '../../../reader-images/resource-reader-images.service';
import { AttractapService } from '../../../attractap.service';
import { AttractapEvent, AuthenticatedWebSocket } from '../../websocket.types';
import { listedReaderResources } from '../resource-list/payload';

/**
 * A picture of a resource in pieces: GET_RESOURCE_IMAGE { resourceId, variant, version, offset }. What the reader may
 * ask for is what its resource list shows, so a signed-out reader gets the pictures of the list it shows signed out,
 * and nothing about any other resource.
 */
@Injectable()
export class AttractapResourceImageHandler {
  private readonly logger = new Logger(AttractapResourceImageHandler.name);

  @Inject(AttractapService)
  private attractapService: AttractapService;

  @Inject(ResourceReaderImagesService)
  private images: ResourceReaderImagesService;

  public async handleGetResourceImage(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const { resourceId, variant, version, offset = 0, requestId } = (data.payload ?? {}) as Record<string, unknown>;
    let result: Record<string, unknown>;
    try {
      const reader = await this.attractapService.findReaderById(socket.readerId);
      const resource = reader ? listedReaderResources(reader.resources).find(({ id }) => id === resourceId) : undefined;
      if (!resource) result = { error: 'RESOURCE_NOT_FOUND' };
      else if (!isResourceImageVariant(variant)) result = { error: 'INVALID_VARIANT' };
      else if (!resource.imageFilename) result = { error: 'IMAGE_NOT_AVAILABLE' };
      // A picture that changed since the reader's list: the new list is on its way.
      else if (version !== resourceImageVersion(resource.imageFilename)) {
        result = { error: 'IMAGE_NOT_AVAILABLE', stale: true };
      } else {
        const loaded = await this.images.load(resource.id, resource.imageFilename, variant);
        result = (loaded && readerImageChunk(loaded, offset)) || { error: 'IMAGE_NOT_AVAILABLE' };
      }
    } catch (error) {
      this.logger.error(`Failed to answer GET_RESOURCE_IMAGE: ${(error as Error).message}`);
      result = { error: 'REQUEST_FAILED' };
    }
    await socket.sendMessage(
      new AttractapEvent(data.type, {
        ...result,
        ...(typeof resourceId === 'number' ? { resourceId } : {}),
        ...(typeof variant === 'string' && variant.length <= 16 ? { variant } : {}),
        ...(typeof version === 'string' && version.length <= 32 ? { version } : {}),
        ...(Number.isSafeInteger(requestId) && (requestId as number) > 0 ? { requestId } : {}),
      }),
    );
  }
}
