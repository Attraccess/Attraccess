import { Test, TestingModule } from '@nestjs/testing';
import { LicenseService } from '../license/license.service';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let app: TestingModule;

  beforeAll(async () => {
    app = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, { provide: LicenseService, useValue: { usesDevelopmentLicense: async () => false } }],
    }).compile();
  });

  describe('/info', () => {
    it('should return api information', async () => {
      const appController = app.get<AppController>(AppController);
      await expect(appController.getInfo()).resolves.toEqual({
        name: 'Attraccess API',
        status: 'ok',
        developmentLicense: false,
      });
    });
  });
});
