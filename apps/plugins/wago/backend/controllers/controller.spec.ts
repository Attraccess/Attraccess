import { BadRequestException } from '@nestjs/common';
import { WagoControllerApi } from './controller';
import type { WagoCommissioningService } from '../commissioning/service';
import type { WagoService } from './service';
import type { WagoCredentialRotationService } from '../credentials/service';
import type { AuthenticatedRequest, PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoNetworkChangeService } from '../network/service';

describe('WagoControllerApi', () => {
  const service = {} as WagoService;
  const commissioning = {
    list: jest.fn(),
    create: jest.fn(),
    deliver: jest.fn(),
    recover: jest.fn(),
  } as unknown as WagoCommissioningService;
  const controller = new WagoControllerApi(service, commissioning, {} as WagoCredentialRotationService);
  const request = { user: { id: 42, authenticationMethod: 'session' } } as AuthenticatedRequest;

  beforeEach(() => jest.clearAllMocks());

  describe.each(['deliverCommissioningSession', 'recoverCommissioningSession'] as const)('%s', (method) => {
    it.each([
      {},
      { confirmInstall: false, temporarySsh: { username: 'operator', password: 'secret' } },
      { confirmInstall: true },
      { confirmInstall: true, temporarySsh: { username: ' ', password: 'secret' } },
      { confirmInstall: true, temporarySsh: { username: 'operator', password: '' } },
    ])('rejects missing consent or credentials: %j', (body) => {
      expect(() => controller[method](7, body, request)).toThrow(BadRequestException);
      expect(commissioning.deliver).not.toHaveBeenCalled();
      expect(commissioning.recover).not.toHaveBeenCalled();
    });
  });

  it('returns the recovery session response and forwards only validated attempt fields', async () => {
    const response = { id: 7, state: 'delivery_failed' };
    jest
      .mocked(commissioning.recover)
      .mockResolvedValue(response as Awaited<ReturnType<WagoCommissioningService['recover']>>);
    const input = { confirmInstall: true, temporarySsh: { username: 'operator', password: 'test-only-secret' } };
    await expect(controller.recoverCommissioningSession(7, input, request)).resolves.toEqual(response);
    expect(commissioning.recover).toHaveBeenCalledWith(7, input, { userId: 42, authenticationMethod: 'session' });
    expect(commissioning.deliver).not.toHaveBeenCalled();
  });

  it('propagates safe recovery errors', async () => {
    jest.mocked(commissioning.recover).mockRejectedValue(new BadRequestException('Runtime snapshot unavailable'));
    await expect(
      controller.recoverCommissioningSession(
        7,
        { confirmInstall: true, temporarySsh: { username: 'operator', password: 'test-only-secret' } },
        request,
      ),
    ).rejects.toThrow('Runtime snapshot unavailable');
  });

  it('passes bounded-session pagination parameters to commissioning', () => {
    controller.commissioningSessions('20', '40');

    expect(commissioning.list).toHaveBeenCalledWith(20, 40);
  });

  it('delivers a missing credential epoch over managed SSH instead of rotating over MQTT', async () => {
    const delivery = { targetHost: '10.0.0.7', mqttServerId: 2 };
    const rotation = {
      epochDelivery: jest.fn().mockResolvedValue(delivery),
      status: jest.fn().mockResolvedValue({ state: 'completed', revision: 1 }),
      rotate: jest.fn(),
    } as unknown as WagoCredentialRotationService;
    const network = { apply: jest.fn() } as unknown as WagoNetworkChangeService;
    const record = jest.fn().mockResolvedValue({ status: 'recorded' });
    const rotating = new WagoControllerApi(
      { getSettings: jest.fn() } as unknown as WagoService,
      commissioning,
      rotation,
      { audit: { record }, logger: { warn: jest.fn() } } as unknown as PluginContext,
      network,
    );

    await expect(rotating.rotateCredentials(1, { confirm: true }, request)).resolves.toEqual({
      state: 'completed',
      revision: 1,
    });

    expect(network.apply).toHaveBeenCalledWith(1, delivery, { userId: 42, authenticationMethod: 'session' });
    expect(rotation.rotate).not.toHaveBeenCalled();
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'wago.credential_rotation', outcome: 'succeeded' }),
    );
  });
});
