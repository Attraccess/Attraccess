import { INestApplication, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Strategy } from 'passport-custom';
import type { Request } from 'express';
import supertest from 'supertest';
import { LicenseRefusalCode } from '@attraccess/application-models';
import { LicenseError, LicenseService } from './license.service';
import { BillingController } from '../billing/billing.controller';
import { BillingService } from '../billing/charges/billing.service';
import { SumUpService } from '../billing/sumup/sumup.service';
import { LiveNotificationsService } from '../billing/live-notifications/live-notifications.service';
import { ResourceFlowsService } from '../resources/flows/resource-flows.service';
import { SseInstrumentation } from '../metrics/instrumentation/sse/sse.helper';
import { ResourceListVisibilityService } from '../resources/visibility/resource-list-visibility.service';
import { ScadaFeedController } from '../scada/config/scada-feed.controller';
import { ScadaFeedSettingsService } from '../scada/config/scada-feed-settings.service';
import { AttractapFirmwareController } from '../attractap/firmware.controller';
import { AttractapFirmwareService } from '../attractap/firmware.service';
import { AttractapGateway } from '../attractap/websockets/websocket.gateway';

const SIGNED_IN = 'Bearer signed-in';

/** Stands in for the real session strategy: one valid token, everything else is refused like an unknown session. */
@Injectable()
class TestSessionStrategy extends PassportStrategy(Strategy, 'session') {
  calls = 0;

  async validate(req: Request) {
    this.calls++;
    if (req.headers.authorization === SIGNED_IN) {
      return {
        id: 1,
        username: 'admin',
        authenticationMethod: 'session',
        effectivePermissions: new Set(['system.settings.manage', 'resources.update', 'billing.manage']),
      };
    }
    throw new UnauthorizedException('Invalid or expired session');
  }
}

/**
 * ATT-1536: on a license-gated route that requires sign-in, sign-in is checked before the license, whatever the order
 * of the decorators. The real LicenseGuard and DualAuthGuard run; only the license verdict and the session lookup are
 * faked.
 */
describe('sign-in before the license over HTTP (ATT-1536)', () => {
  let app: INestApplication;
  let strategy: TestSessionStrategy;
  const verifyLicense = jest.fn();
  const handleTransactionCallback = jest.fn();
  const getFirmwares = jest.fn();

  const refuse = () =>
    verifyLicense.mockRejectedValue(
      new LicenseError('LICENSE_KEY_NOT_CONFIGURED', LicenseRefusalCode.KeyNotConfigured),
    );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [BillingController, ScadaFeedController, AttractapFirmwareController],
      providers: [
        TestSessionStrategy,
        { provide: LicenseService, useValue: { verifyLicense } },
        { provide: BillingService, useValue: {} },
        { provide: SumUpService, useValue: { handleTransactionCallback } },
        { provide: LiveNotificationsService, useValue: {} },
        { provide: ResourceFlowsService, useValue: {} },
        { provide: SseInstrumentation, useValue: {} },
        { provide: ResourceListVisibilityService, useValue: { canSee: async () => true } },
        { provide: ScadaFeedSettingsService, useValue: {} },
        { provide: AttractapFirmwareService, useValue: { getFirmwares } },
        { provide: AttractapGateway, useValue: {} },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.use(cookieParser());
    await app.init();
    strategy = moduleRef.get(TestSessionStrategy);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    strategy.calls = 0;
    refuse();
  });

  const http = () => supertest(app.getHttpServer());

  // One route per decorator layout.
  const layouts = [
    ['class license, method @Auth (billing)', '/billing/configuration'],
    ['class @Auth above class license (SCADA feed)', '/mqtt/servers/1/scada'],
    ['method @Auth above method license (firmwares)', '/attractap/firmwares'],
  ] as const;

  describe.each(layouts)('%s', (_layout, path) => {
    it('answers 401, not the license refusal, without credentials', async () => {
      const res = await http().get(path).expect(401);

      expect(res.body).toEqual({ statusCode: 401, message: 'Authentication required', error: 'Unauthorized' });
      expect(verifyLicense).not.toHaveBeenCalled();
    });

    it('answers 401 to an invalid bearer token', async () => {
      const res = await http().get(path).set('Authorization', 'Bearer expired').expect(401);

      expect(res.body).toEqual({ statusCode: 401, message: 'Authentication required', error: 'Unauthorized' });
      expect(verifyLicense).not.toHaveBeenCalled();
    });

    it('answers 401 to an invalid session cookie', async () => {
      const res = await http().get(path).set('Cookie', 'auth-session=expired').expect(401);

      expect(res.body).toEqual({ statusCode: 401, message: 'Authentication required', error: 'Unauthorized' });
      expect(verifyLicense).not.toHaveBeenCalled();
    });

    it('keeps the license refusal for a signed-in caller', async () => {
      const res = await http().get(path).set('Authorization', SIGNED_IN).expect(403);

      expect(res.body).toMatchObject({ statusCode: 403, code: LicenseRefusalCode.KeyNotConfigured });
      // Signed in once, inside the license guard; the refusal ends the request before the auth guard's own run.
      expect(strategy.calls).toBe(1);
    });
  });

  it('answers a plain 401 on the live transactions stream (SSE) without credentials', async () => {
    const res = await http().get('/billing/transactions/live').expect(401);

    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({ statusCode: 401, message: 'Authentication required', error: 'Unauthorized' });
    expect(verifyLicense).not.toHaveBeenCalled();
  });

  it('signs in once when the license is valid: the auth guard reuses the sign-in done for the license check', async () => {
    verifyLicense.mockResolvedValue({ valid: true });
    getFirmwares.mockResolvedValue([]);

    await http().get('/attractap/firmwares').set('Authorization', SIGNED_IN).expect(200, []);
    expect(strategy.calls).toBe(1);
  });

  describe('a public license-gated route (SumUp callback)', () => {
    it('reaches its handler without sign-in when licensed', async () => {
      verifyLicense.mockResolvedValue({ valid: true });

      await http().post('/billing/top-up/sumup/callback').send({ id: 'tx' }).expect(201, { message: 'OK' });
      expect(handleTransactionCallback).toHaveBeenCalled();
      expect(strategy.calls).toBe(0);
    });

    it('still answers the license refusal, not 401, when unlicensed', async () => {
      const res = await http().post('/billing/top-up/sumup/callback').send({ id: 'tx' }).expect(403);

      expect(res.body.code).toBe(LicenseRefusalCode.KeyNotConfigured);
      expect(handleTransactionCallback).not.toHaveBeenCalled();
    });
  });
});
