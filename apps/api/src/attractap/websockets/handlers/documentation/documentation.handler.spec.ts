/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { DocumentationType } from '@attraccess/application-models';
import { Test } from '@nestjs/testing';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { SettingsService } from '../../../../settings/settings.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapService } from '../../../attractap.service';
import { AttractapEventType } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { CardSessionService } from '../ui/card-session.service';
import * as compiler from './documentation-compiler';
import { DocumentationImagesService } from './documentation-images.service';
import { AttractapDocumentationHandler } from './documentation.handler';

const MARKDOWN = `# Sicherheit\n\nBrille tragen.\n\n![Spindel](https://example.test/a.png)\n\n# Start\n\nEinschalten.`;

describe('AttractapDocumentationHandler', () => {
  let handler: AttractapDocumentationHandler;
  let resource: Record<string, unknown>;
  let canSee: jest.Mock;
  let getUrl: jest.Mock;
  const images = { load: jest.fn(), peek: jest.fn() };
  let socket: any;

  beforeEach(async () => {
    resource = { id: 5, documentationType: DocumentationType.MARKDOWN, documentationMarkdown: MARKDOWN };
    canSee = jest.fn().mockResolvedValue(true);
    getUrl = jest.fn().mockResolvedValue('https://makerspace.test/');
    images.load.mockReset().mockResolvedValue(null);
    images.peek.mockReset().mockReturnValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapDocumentationHandler,
        ResourceActionGuard,
        { provide: ResourceUsageService, useValue: {} },
        CardSessionService,
        { provide: AttractapService, useValue: { findReaderById: jest.fn(async () => ({ resources: [resource] })) } },
        { provide: UsersService, useValue: { findOne: jest.fn().mockResolvedValue({ id: 7 }) } },
        { provide: ResourceListVisibilityService, useValue: { canSee } },
        { provide: RbacService, useValue: { getEffectivePermissions: jest.fn().mockResolvedValue(new Set()) } },
        { provide: SettingsService, useValue: { getUrl } },
        { provide: DocumentationImagesService, useValue: images },
      ],
    }).compile();
    handler = moduleRef.get(AttractapDocumentationHandler);
    socket = { readerId: 42, state: { verifiedUserId: 7 }, sendMessage: jest.fn().mockResolvedValue(true) };
  });

  const reply = () => socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  const get = async (payload: Record<string, unknown> = {}) => {
    await handler.handleGetDocumentation(socket, {
      type: AttractapEventType.GET_DOCUMENTATION,
      payload: { resourceId: 5, requestId: 1, ...payload },
    } as any);
    return reply();
  };
  const getImage = async (payload: Record<string, unknown>) => {
    await handler.handleGetDocumentationImage(socket, {
      type: AttractapEventType.GET_DOCUMENTATION_IMAGE,
      payload: { resourceId: 5, ...payload },
    } as any);
    return reply();
  };

  it('answers the chapters first, then one page at a time', async () => {
    const contents = await get();
    expect(contents).toMatchObject({
      kind: 'markdown',
      requestId: 1,
      truncated: false,
      webUrl: 'https://makerspace.test/resources/5/documentation',
      pages: [
        { title: 'Sicherheit', chapter: 1, part: 1 },
        { title: 'Start', chapter: 2, part: 1 },
      ],
    });
    expect(contents.blocks).toBeUndefined();
    const page = await get({ page: 1, version: contents.version });
    expect(page).toMatchObject({ page: 1, blocks: [{ t: 'p', r: ['Einschalten.'] }] });
    expect(page.pages).toBeUndefined();
    for (const unknown of [9, -1, 'map']) {
      expect(await get({ page: unknown })).toMatchObject({ error: 'PAGE_NOT_FOUND' });
    }
  });

  it('opens a document without headings right away', async () => {
    resource.documentationMarkdown = 'Nur ein Absatz.';
    expect(await get()).toMatchObject({ page: 0, blocks: [{ t: 'p' }], pages: [{ chapter: 1 }] });
  });

  it('never mixes pages of two versions', async () => {
    const { version } = await get();
    resource.documentationMarkdown = `${MARKDOWN}\n\nNeu.`;
    expect(await get({ page: 1, version })).toMatchObject({ error: 'DOCUMENTATION_CHANGED' });
  });

  it('gives a linked page as a QR code, or the Attraccess page when the address is too long for one', async () => {
    Object.assign(resource, {
      documentationType: DocumentationType.URL,
      documentationUrl: 'https://example.test/manual',
    });
    const webUrl = 'https://makerspace.test/resources/5/documentation';
    expect(await get()).toMatchObject({
      kind: 'url',
      url: 'https://example.test/manual',
      qrUrl: 'https://example.test/manual',
    });
    resource.documentationUrl = `https://example.test/${'a'.repeat(300)}`;
    expect(await get()).toMatchObject({ kind: 'url', qrUrl: webUrl });
  });

  it.each([
    ['http://wiki/manual', 'http://wiki/manual'],
    ['HTTPS://Example.test/a', 'HTTPS://Example.test/a'],
    ['  https://example.test/a ', 'https://example.test/a'],
  ])('passes on the web address %j', async (documentationUrl, url) => {
    Object.assign(resource, { documentationType: DocumentationType.URL, documentationUrl });
    expect(await get()).toMatchObject({ kind: 'url', url, qrUrl: url });
  });

  it.each([
    'javascript:void(0)',
    'ftp://example.test',
    'example.test',
    'https:example.test',
    'data:text/plain,http://example.test',
  ])('gives the Attraccess page instead of the stored link %s', async (documentationUrl) => {
    Object.assign(resource, { documentationType: DocumentationType.URL, documentationUrl });
    const webUrl = 'https://makerspace.test/resources/5/documentation';
    expect(await get()).toEqual({ kind: 'url', url: webUrl, webUrl, qrUrl: webUrl, resourceId: 5, requestId: 1 });
    getUrl.mockResolvedValue(null);
    expect(await get()).toEqual({ error: 'NO_DOCUMENTATION', resourceId: 5, requestId: 1 });
  });

  it('offers no address of its own without a configured public one', async () => {
    getUrl.mockResolvedValue(null);
    expect(await get()).toMatchObject({ webUrl: null });
  });

  it('sends a picture in pieces, named by its number in this document only', async () => {
    images.load.mockResolvedValue({ jpeg: Buffer.alloc(20_000, 7), width: 440, height: 200 });
    const { version } = await get();
    const first = await getImage({ version, image: 0, offset: 0 });
    expect(images.load).toHaveBeenCalledWith('https://example.test/a.png');
    expect(first).toMatchObject({ image: 0, offset: 0, size: 20_000, width: 440, height: 200 });
    const second = await getImage({ version, image: 0, offset: Buffer.from(first.data, 'base64').length });
    expect(Buffer.from(first.data, 'base64').length + Buffer.from(second.data, 'base64').length).toBe(20_000);
    images.load.mockClear();
    expect(await getImage({ version, image: 1, offset: 0 })).toMatchObject({ image: 1, error: 'IMAGE_NOT_AVAILABLE' });
    expect(images.load).not.toHaveBeenCalled();
  });

  it('reserves the space of a known picture and replaces one that failed', async () => {
    images.peek.mockReturnValue({ width: 440, height: 220 });
    expect((await get({ page: 0 })).blocks).toContainEqual({ t: 'i', n: 0, a: 'Spindel', w: 440, h: 220 });
    images.peek.mockReturnValue(null);
    expect((await get({ page: 0 })).blocks).toContainEqual({ t: 'x', a: 'Spindel' });
  });

  it('tells nothing about a machine the person may not see, or one without documentation', async () => {
    canSee.mockResolvedValue(false);
    expect(await get()).toEqual({ error: 'RESOURCE_NOT_FOUND', resourceId: 5, requestId: 1 });
    canSee.mockResolvedValue(true);
    resource.documentationMarkdown = '  ';
    expect(await get()).toMatchObject({ error: 'NO_DOCUMENTATION' });
  });

  it('refuses a picture of an older version', async () => {
    const { version } = await get();
    resource.documentationMarkdown = `${MARKDOWN}\n\nNeu.`;
    expect(await getImage({ version, image: 0 })).toMatchObject({ error: 'DOCUMENTATION_CHANGED' });
    expect(images.load).not.toHaveBeenCalled();
  });

  it('sends text the parser cannot manage to the phone, and tries it only once', async () => {
    // Null is the compiler's answer to text it gave up on.
    const compile = jest.spyOn(compiler, 'compileDocumentationWithin').mockReturnValue(null);
    const webUrl = 'https://makerspace.test/resources/5/documentation';
    expect(await get()).toMatchObject({ kind: 'url', qrUrl: webUrl });
    expect(await get()).toMatchObject({ kind: 'url', qrUrl: webUrl });
    expect(compile).toHaveBeenCalledTimes(1);
    getUrl.mockResolvedValue(null);
    expect(await get()).toMatchObject({ error: 'NO_DOCUMENTATION' });
    compile.mockRestore();
  });

  it('never sends more than the connection takes', async () => {
    // Every letter of these addresses becomes six.
    resource.documentationMarkdown = Array.from({ length: 28 }, (_, i) => `[a](/${i}${'ä'.repeat(320)})`).join('');
    const page = await get();
    expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(60 * 1024);
    resource.documentationMarkdown = `# ${'ß'.repeat(110)}\n\nText\n\n`.repeat(260);
    expect(Buffer.byteLength(JSON.stringify(await get()))).toBeLessThan(60 * 1024);
  });
});
