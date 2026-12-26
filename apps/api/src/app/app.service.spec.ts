import { COMPANION_PLATFORMS } from '../companion/companion.types';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { LicenseService } from '../license/license.service';
import {
  AppService,
  DEVELOPMENT_LICENSE_LOOKUP_TIMEOUT_MS,
  DEVELOPMENT_LICENSE_WARNING_INTERVAL_MS,
} from './app.service';

describe('AppService', () => {
  const usesDevelopmentLicense = jest.fn<Promise<boolean>, []>();
  let service: AppService;

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      providers: [AppService, { provide: LicenseService, useValue: { usesDevelopmentLicense } }],
    }).compile();

    service = app.get<AppService>(AppService);
  });

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    usesDevelopmentLicense.mockReset();
  });

  describe('getInfo', () => {
    it('should return api information', async () => {
      usesDevelopmentLicense.mockResolvedValue(false);
      await expect(service.getInfo()).resolves.toEqual({
        name: 'Attraccess API',
        status: 'ok',
        developmentLicense: false,
        companionPlatforms: COMPANION_PLATFORMS,
      });
    });

    it('reports a development license in use, and nothing else about it', async () => {
      usesDevelopmentLicense.mockResolvedValue(true);
      await expect(service.getInfo()).resolves.toEqual({
        name: 'Attraccess API',
        status: 'ok',
        developmentLicense: true,
        companionPlatforms: COMPANION_PLATFORMS,
      });
    });

    it('still answers when the license cannot be read, with the flag off', async () => {
      usesDevelopmentLicense.mockRejectedValue(new Error('database down'));
      await expect(service.getInfo()).resolves.toEqual({
        name: 'Attraccess API',
        status: 'ok',
        developmentLicense: false,
        companionPlatforms: COMPANION_PLATFORMS,
      });
      expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('database down'));
    });

    it('does not wait for a license lookup that hangs', async () => {
      jest.useFakeTimers();
      usesDevelopmentLicense.mockReturnValue(new Promise(() => undefined));
      const info = service.getInfo();
      await jest.advanceTimersByTimeAsync(DEVELOPMENT_LICENSE_LOOKUP_TIMEOUT_MS);
      await expect(info).resolves.toMatchObject({ name: 'Attraccess API', status: 'ok', developmentLicense: false });
      expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('timed out'));
    });

    it('uses an answer that arrives just before the limit, and leaves no timer behind', async () => {
      jest.useFakeTimers();
      usesDevelopmentLicense.mockReturnValue(
        new Promise((resolve) => setTimeout(() => resolve(true), DEVELOPMENT_LICENSE_LOOKUP_TIMEOUT_MS - 1)),
      );
      const info = service.getInfo();
      await jest.advanceTimersByTimeAsync(DEVELOPMENT_LICENSE_LOOKUP_TIMEOUT_MS - 1);
      await expect(info).resolves.toMatchObject({ developmentLicense: true });
      expect(jest.getTimerCount()).toBe(0);
    });

    it('logs a lookup that keeps failing at most once a minute, as every open tab polls /info', async () => {
      jest.useFakeTimers();
      usesDevelopmentLicense.mockRejectedValue(new Error('database down'));
      await service.getInfo();
      await service.getInfo();
      expect(Logger.prototype.warn).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(DEVELOPMENT_LICENSE_WARNING_INTERVAL_MS);
      await service.getInfo();
      expect(Logger.prototype.warn).toHaveBeenCalledTimes(2);
    });
  });
});
