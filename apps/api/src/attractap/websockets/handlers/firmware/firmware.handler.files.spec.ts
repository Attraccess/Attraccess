/* eslint-disable @typescript-eslint/no-explicit-any */
import { closeSync, fstatSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { cleanupSocketState } from '../../websocket-disconnect-cleanup';
import { AttractapFirmwareHandler } from './firmware.handler';

const IMAGE = Buffer.alloc(8192, 3);

/** With real files. */
describe('AttractapFirmwareHandler firmware files', () => {
  let folder: string;
  let previousFolder: string | undefined;
  let handler: AttractapFirmwareHandler;
  let socket: any;
  let signedImage: { image: { path: string; size: number }; version: string } | null;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'firmware-files-'));
    writeFileSync(join(folder, 'image.bin'), IMAGE);
    previousFolder = process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR;
    process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR = folder;
    signedImage = { image: { path: join(folder, 'image.bin'), size: IMAGE.length }, version: '2.0.0' };
    const logger = { log: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() };
    handler = Object.assign(Object.create(AttractapFirmwareHandler.prototype), {
      logger,
      attractapService: { updateReaderFirmware: jest.fn(), recordReaderBuild: jest.fn() },
      firmwareService: {
        getFirmwareDefinition: jest.fn(() => ({
          name: 'attractap',
          variant: 'touch',
          version: '2.0.0',
          filename: 'image.bin',
        })),
      },
      metricsService: { attractapFirmwareUpdatesTotal: { inc: jest.fn() } },
      uiHandler: { onFirmwareInfo: jest.fn().mockResolvedValue(undefined) },
      conversionTransfer: {
        chunk: jest.fn().mockResolvedValue(null),
        stagingInUse: jest.fn().mockResolvedValue(false),
      },
      securedUpdates: { prepare: jest.fn(async () => signedImage) },
    });
    socket = { id: 's', readerId: 1, state: { ota: null }, sendMessage: jest.fn(), sendBinaryData: jest.fn() };
  });

  afterEach(() => {
    if (previousFolder === undefined) delete process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR;
    else process.env.ATTRACTAP_FIRMWARE_ASSETS_DIR = previousFolder;
    rmSync(folder, { recursive: true, force: true });
  });

  const requestChunk = (offset: number) =>
    handler.handleFirmwareChunkRequest(socket, { payload: { offset, length: 1024 } } as any);
  const isOpen = (fd: number) => {
    try {
      fstatSync(fd);
      return true;
    } catch {
      return false;
    }
  };

  it.each(['plain', 'secure'])('closes firmware files reliably (%s reader)', async (profile) => {
    const offer = () =>
      handler.handleFirmwareInfo(socket, {
        payload: { name: 'attractap', variant: 'touch', version: '1.0.0', profile, release: true, secureVersion: 1 },
      } as any);
    await offer();
    await requestChunk(1024);
    const first = socket.state.ota.fd;
    expect(isOpen(first)).toBe(true);

    await offer();

    expect(isOpen(first)).toBe(false);
    expect(socket.state.ota.fd).toBeUndefined();

    // The new offer is served from the beginning.
    await requestChunk(0);
    expect(socket.sendBinaryData).toHaveBeenCalledTimes(2);
    const second = socket.state.ota.fd;
    expect(isOpen(second)).toBe(true);

    cleanupSocketState(socket, {
      uiHandler: { cleanup: jest.fn() },
      crashReportHandler: { discardCoredumpUpload: jest.fn() },
    } as any);
    expect(isOpen(second)).toBe(false);
  });

  it('closes an image only once', () => {
    const fd = openSync(join(folder, 'image.bin'), 'r');
    socket.state.ota = { path: 'x', size: 1, fd };
    const clean = () =>
      cleanupSocketState(socket, {
        uiHandler: { cleanup: jest.fn() },
        crashReportHandler: { discardCoredumpUpload: jest.fn() },
      } as any);
    clean();
    // The number is free again and now belongs to another file.
    const reused = openSync(join(folder, 'image.bin'), 'r');
    expect(reused).toBe(fd);
    clean();

    expect(isOpen(reused)).toBe(true);
    closeSync(reused);
  });
});
