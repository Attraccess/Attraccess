import { WagoControllerApi } from './controller';
import type { WagoDeviceLock } from './device-lock';
import type { WagoService } from './service';
import type { WagoCredentialRotationService } from '../credentials/service';
import type { AuthenticatedRequest, PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoNetworkChangeService } from '../network/service';

describe('WagoControllerApi', () => {
  const request = { user: { id: 42, authenticationMethod: 'session' } } as AuthenticatedRequest;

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
      {} as WagoDeviceLock,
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
