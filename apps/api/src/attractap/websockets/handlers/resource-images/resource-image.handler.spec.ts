/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { Test } from '@nestjs/testing';
import { AttractapService } from '../../../attractap.service';
import {
  resourceImageVersion,
  ResourceReaderImagesService,
} from '../../../reader-images/resource-reader-images.service';
import { AttractapEventType } from '../../websocket.types';
import { AttractapResourceImageHandler } from './resource-image.handler';

describe('AttractapResourceImageHandler', () => {
  let handler: AttractapResourceImageHandler;
  let resources: Record<string, unknown>[];
  const images = { load: jest.fn() };
  let socket: any;

  const version = resourceImageVersion('a.jpg');

  beforeEach(async () => {
    resources = [
      { id: 5, name: 'Laser', imageFilename: 'a.jpg' },
      { id: 6, name: 'Saw', imageFilename: null },
    ];
    images.load.mockReset().mockResolvedValue({ jpeg: Buffer.alloc(20_000, 7), width: 72, height: 72 });
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapResourceImageHandler,
        { provide: AttractapService, useValue: { findReaderById: jest.fn(async () => ({ resources })) } },
        { provide: ResourceReaderImagesService, useValue: images },
      ],
    }).compile();
    handler = moduleRef.get(AttractapResourceImageHandler);
    // Nobody is signed in: pictures are part of the list a reader shows to everybody.
    socket = { readerId: 42, state: {}, sendMessage: jest.fn().mockResolvedValue(true) };
  });

  const get = async (payload: Record<string, unknown>) => {
    await handler.handleGetResourceImage(socket, { type: AttractapEventType.GET_RESOURCE_IMAGE, payload } as any);
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  };

  it('sends a picture in pieces to a signed-out reader', async () => {
    const first = await get({ resourceId: 5, variant: 'thumb', version, offset: 0, requestId: 3 });
    expect(images.load).toHaveBeenCalledWith(5, 'a.jpg', 'thumb');
    expect(first).toMatchObject({
      resourceId: 5,
      variant: 'thumb',
      version,
      requestId: 3,
      offset: 0,
      size: 20_000,
      width: 72,
      height: 72,
    });
    const firstBytes = Buffer.from(first.data, 'base64').length;
    expect(firstBytes).toBe(12 * 1024);
    const second = await get({ resourceId: 5, variant: 'thumb', version, offset: firstBytes });
    expect(firstBytes + Buffer.from(second.data, 'base64').length).toBe(20_000);
  });

  it('answers a chunk of a signed-in reader the same', async () => {
    socket.state.verifiedUserId = 7;
    expect(await get({ resourceId: 5, variant: 'badge', version, offset: 0 })).toMatchObject({ size: 20_000 });
  });

  it.each([0.5, -1, 20_000, 'x', null])('refuses the offset %p', async (offset) => {
    expect(await get({ resourceId: 5, variant: 'thumb', version, offset })).toMatchObject({
      error: 'IMAGE_NOT_AVAILABLE',
    });
  });

  it('tells nothing about a resource the reader does not list', async () => {
    expect(await get({ resourceId: 99, variant: 'thumb', version })).toEqual({
      error: 'RESOURCE_NOT_FOUND',
      resourceId: 99,
      variant: 'thumb',
      version,
    });
    expect(images.load).not.toHaveBeenCalled();
  });

  it('lists the first ten resources by name, as the resource list does', async () => {
    resources = Array.from({ length: 11 }, (_, index) => ({
      id: 100 + index,
      name: `Machine ${String(index).padStart(2, '0')}`,
      imageFilename: 'a.jpg',
    }));
    expect(await get({ resourceId: 109, variant: 'thumb', version })).toMatchObject({ size: 20_000 });
    expect(await get({ resourceId: 110, variant: 'thumb', version })).toMatchObject({ error: 'RESOURCE_NOT_FOUND' });
  });

  it('says there is no picture for a resource without one', async () => {
    expect(await get({ resourceId: 6, variant: 'thumb', version })).toMatchObject({ error: 'IMAGE_NOT_AVAILABLE' });
    expect(images.load).not.toHaveBeenCalled();
  });

  it('refuses a version that is not the current one, marking it stale', async () => {
    resources[0].imageFilename = 'b.jpg';
    expect(await get({ resourceId: 5, variant: 'thumb', version })).toMatchObject({
      error: 'IMAGE_NOT_AVAILABLE',
      stale: true,
    });
    expect(images.load).not.toHaveBeenCalled();
  });

  it('refuses a variant it does not know', async () => {
    expect(await get({ resourceId: 5, variant: 'poster', version })).toMatchObject({ error: 'INVALID_VARIANT' });
    expect(await get({ resourceId: 5, variant: '__proto__', version })).toMatchObject({ error: 'INVALID_VARIANT' });
  });

  it('answers IMAGE_NOT_AVAILABLE for a picture that cannot be made, and REQUEST_FAILED for a fault', async () => {
    images.load.mockResolvedValueOnce(null);
    expect(await get({ resourceId: 5, variant: 'thumb', version })).toMatchObject({ error: 'IMAGE_NOT_AVAILABLE' });
    images.load.mockRejectedValueOnce(new Error('boom'));
    expect(await get({ resourceId: 5, variant: 'thumb', version })).toMatchObject({ error: 'REQUEST_FAILED' });
  });
});
