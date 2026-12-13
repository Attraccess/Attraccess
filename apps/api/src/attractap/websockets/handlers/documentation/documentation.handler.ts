import { createHash } from 'crypto';
import { DocumentationType } from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { SettingsService } from '../../../../settings/settings.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { AttractapService } from '../../../attractap.service';
import { AttractapEvent, AuthenticatedWebSocket } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import type { CompiledDocumentation, DocumentationBlock, DocumentationPage } from './documentation-blocks';
import { compileDocumentationWithin } from './documentation-compiler';
import { DocumentationImagesService } from './documentation-images.service';

/** More characters make a QR code too fine for a phone to read from the reader's display. */
export const MAX_QR_LENGTH = 200;
/** Bytes of a picture in one message; base64 makes it 16 KiB. */
const IMAGE_CHUNK_BYTES = 12 * 1024;
const COMPILED_CACHE_SIZE = 32;
/** Ordinary text of the full length takes a twentieth of this, more on a small server. Nothing else runs meanwhile. */
const COMPILE_TIMEOUT_MS = 2_000;
/** A document that took too long is tried again after this. */
const COMPILE_RETRY_MS = 10 * 60_000;
/** A message over 64 KB (MAX_MESSAGE_BYTES of the session) would end the reader's connection. */
const MAX_ANSWER_BYTES = 56 * 1024;

type DocumentedResource = {
  documentationType?: DocumentationType | null;
  documentationMarkdown?: string | null;
  documentationUrl?: string | null;
};

/** Whether the reader has something to show for this machine. */
export function hasReaderDocumentation(resource: DocumentedResource): boolean {
  return resource.documentationType === DocumentationType.MARKDOWN
    ? Boolean(resource.documentationMarkdown?.trim())
    : resource.documentationType === DocumentationType.URL && Boolean(resource.documentationUrl?.trim());
}

/**
 * A machine's documentation on the reader: GET_DOCUMENTATION answers the chapter list and one page at a time,
 * GET_DOCUMENTATION_IMAGE a picture in pieces. Who may see the machine may read its documentation, as on the web.
 */
@Injectable()
export class AttractapDocumentationHandler {
  private readonly logger = new Logger(AttractapDocumentationHandler.name);
  private readonly compiled = new Map<string, { document: CompiledDocumentation | null; at: number }>();

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(AttractapService)
  private attractapService: AttractapService;

  @Inject(ResourceListVisibilityService)
  private listVisibility: ResourceListVisibilityService;

  @Inject(RbacService)
  private rbacService: RbacService;

  @Inject(SettingsService)
  private settings: SettingsService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(DocumentationImagesService)
  private images: DocumentationImagesService;

  public async handleGetDocumentation(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const { page, version: knownVersion } = (data.payload ?? {}) as { page?: unknown; version?: unknown };
    await this.answer(socket, data, async (resource, resourceId) => {
      const appUrl = await this.appUrl();
      const webUrl = appUrl ? `${appUrl}/resources/${resourceId}/documentation` : null;
      if (resource.documentationType === DocumentationType.URL) {
        const url = (resource.documentationUrl ?? '').trim();
        return { kind: 'url', url, webUrl, qrUrl: url.length <= MAX_QR_LENGTH ? url : webUrl };
      }
      const { document, version } = this.compile(resource.documentationMarkdown ?? '', appUrl);
      if (!document) return this.onThePhoneOnly(webUrl);
      // Pages of two versions must not be mixed; the reader starts over with the new one.
      if (knownVersion !== undefined && knownVersion !== version) return { error: 'DOCUMENTATION_CHANGED' };
      const index = page === undefined ? (document.pages.length === 1 ? 0 : null) : page;
      if (index !== null && !(Number.isInteger(index) && document.pages[index as number]))
        return { error: 'PAGE_NOT_FOUND' };
      const answer = {
        kind: 'markdown',
        version,
        webUrl,
        truncated: document.truncated,
        // The chapter list comes with the first answer only; the reader keeps it.
        ...(page === undefined
          ? { pages: document.pages.map(({ title, chapter, part }) => ({ title, chapter, part })) }
          : {}),
        ...(index === null
          ? {}
          : { page: index, ...this.readerPage(document.pages[index as number], document.images, webUrl) }),
      };
      return Buffer.byteLength(JSON.stringify(answer)) > MAX_ANSWER_BYTES ? this.onThePhoneOnly(webUrl) : answer;
    });
  }

  public async handleGetDocumentationImage(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const {
      image,
      offset = 0,
      version,
    } = (data.payload ?? {}) as { image?: unknown; offset?: unknown; version?: unknown };
    await this.answer(
      socket,
      data,
      async (resource) => {
        const current = this.compile(resource.documentationMarkdown ?? '', await this.appUrl());
        if (version !== current.version || !current.document) return { error: 'DOCUMENTATION_CHANGED' };
        // Only pictures of this document: the reader names them by number, never by address.
        const url = Number.isInteger(image) ? current.document.images[image as number] : undefined;
        const loaded = url ? await this.images.load(url) : null;
        if (
          !loaded ||
          !Number.isInteger(offset) ||
          (offset as number) < 0 ||
          (offset as number) >= loaded.jpeg.length
        ) {
          return { error: 'IMAGE_NOT_AVAILABLE' };
        }
        const start = offset as number;
        return {
          offset: start,
          size: loaded.jpeg.length,
          width: loaded.width,
          height: loaded.height,
          data: loaded.jpeg.subarray(start, start + IMAGE_CHUNK_BYTES).toString('base64'),
        };
      },
      { image },
    );
  }

  /** Text that is too much for the reader: the QR code of its page on the web. */
  private onThePhoneOnly(webUrl: string | null): Record<string, unknown> {
    return webUrl ? { kind: 'url', url: webUrl, webUrl, qrUrl: webUrl } : { error: 'NO_DOCUMENTATION' };
  }

  /** The checks both requests share, and one reply whatever happens. */
  private async answer(
    socket: AuthenticatedWebSocket,
    data: AttractapEvent['data'],
    build: (resource: DocumentedResource, resourceId: number) => Promise<Record<string, unknown>>,
    echo: Record<string, unknown> = {},
  ): Promise<void> {
    const userId = socket.state.verifiedUserId;
    const { resourceId, requestId, cardSessionId } = (data.payload ?? {}) as {
      resourceId: number;
      requestId?: number;
      cardSessionId?: unknown;
    };
    this.cardSessions.resume(socket, cardSessionId, userId);
    if (!(await this.resourceActionGuard.validateResourceAction(socket, resourceId, data.type, requestId))) return;

    let result: Record<string, unknown>;
    try {
      const effectivePermissions = await this.rbacService.getEffectivePermissions(userId);
      const resource = (await this.attractapService.findReaderById(socket.readerId))?.resources.find(
        ({ id }) => id === resourceId,
      );
      if (!resource || !(await this.listVisibility.canSee({ id: userId, effectivePermissions }, resourceId))) {
        result = { error: 'RESOURCE_NOT_FOUND' };
      } else if (!hasReaderDocumentation(resource)) result = { error: 'NO_DOCUMENTATION' };
      else result = await build(resource, resourceId);
    } catch (error) {
      const { type } = data;
      this.logger.error(`Failed to answer ${type}: ${(error as Error).message}`);
      result = { error: 'REQUEST_FAILED' };
    }
    await socket.sendMessage(
      new AttractapEvent(data.type, {
        ...echo,
        ...result,
        resourceId,
        ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}),
      }),
    );
  }

  private compile(
    markdown: string,
    appUrl: string | null,
  ): { document: CompiledDocumentation | null; version: string } {
    const version = createHash('sha256').update(`${appUrl}\n${markdown}`).digest('base64url').slice(0, 12);
    let entry = this.compiled.get(version);
    if (!entry || (!entry.document && Date.now() - entry.at > COMPILE_RETRY_MS)) {
      const document = compileDocumentationWithin(COMPILE_TIMEOUT_MS, markdown, { appUrl, untitled: 'Info' });
      if (!document) this.logger.warn(`Documentation ${version} is too much to read; it is offered on the phone only`);
      entry = { document, at: Date.now() };
    }
    this.compiled.delete(version);
    this.compiled.set(version, entry);
    if (this.compiled.size > COMPILED_CACHE_SIZE) this.compiled.delete(this.compiled.keys().next().value);
    return { document: entry.document, version };
  }

  private readerPage(page: DocumentationPage, images: string[], webUrl: string | null) {
    return {
      blocks: page.blocks.map((block): DocumentationBlock => {
        if (block.t !== 'i') return block;
        const size = this.images.peek(images[block.n]);
        if (size === null) return { t: 'x', a: block.a };
        return size ? { ...block, w: size.width, h: size.height } : block;
      }),
      links: page.links.map(({ url, title }) => ({ url, title, qrUrl: url.length <= MAX_QR_LENGTH ? url : webUrl })),
    };
  }

  private async appUrl(): Promise<string | null> {
    return ((await this.settings.getUrl().catch(() => null)) || '').replace(/\/+$/, '') || null;
  }
}
