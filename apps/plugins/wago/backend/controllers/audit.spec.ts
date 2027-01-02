import type { AuthenticatedRequest, PluginAuditReceipt, PluginContext } from '@attraccess/plugins-backend-sdk';
import { BadRequestException } from '@nestjs/common';
import { WagoControllerApi } from './controller';
import type { WagoService } from './service';
import type { WagoRemovalOptions } from './model';
import type { WagoDeviceLock } from './device-lock';
import type { WagoCredentialRotationService } from '../credentials/service';

/** Like WagoDeviceLock.remove: the removal callback gets the options it was called with. */
const removeLikeTheService = async (
  _id: number,
  remove: (assertOwned: () => Promise<void>, options: WagoRemovalOptions) => Promise<unknown>,
  _force?: boolean,
  options: WagoRemovalOptions = {},
) => {
  await remove(async () => undefined, options);
};

describe('WAGO HTTP administration audit hooks', () => {
  const record = jest.fn<Promise<PluginAuditReceipt>, [{ action: string; outcome: string }]>();
  const warn = jest.fn();
  const service = {
    remove: jest.fn(),
    removalInfo: jest.fn(),
    publishDraft: jest.fn(),
    rollback: jest.fn(),
  };
  const lock = { remove: jest.fn(removeLikeTheService) };
  const request = { user: { id: 7, authenticationMethod: 'session' }, body: { userId: 999 } } as AuthenticatedRequest;
  const controller = new WagoControllerApi(
    service as unknown as WagoService,
    lock as unknown as WagoDeviceLock,
    {} as WagoCredentialRotationService,
    { audit: { record }, logger: { warn } } as unknown as PluginContext,
  );
  beforeEach(() => {
    jest.resetAllMocks();
    record.mockResolvedValue({ status: 'recorded' });
    lock.remove.mockImplementation(removeLikeTheService);
  });

  const routes = [
    {
      action: 'unclaim',
      call: () => controller.removeController(12, request),
      service: service.remove,
      value: 'SECRET-hardware-id',
      details: {},
    },
    {
      action: 'forced_unclaim',
      call: () => controller.removeController(12, request, 'true'),
      service: service.remove,
      value: 'SECRET-hardware-id',
      details: {},
    },
  ];

  it('passes force through only when it was asked for', async () => {
    service.remove.mockResolvedValue('hardware');
    await controller.removeController(12, request);
    await controller.removeController(12, request, 'true');
    expect(lock.remove.mock.calls.map((call: unknown[]) => call[2])).toEqual([false, true]);
    await expect(controller.removeController(12, request, 'yes')).rejects.toBeInstanceOf(BadRequestException);
    expect(lock.remove).toHaveBeenCalledTimes(2);
  });

  describe('manual revocation confirmation', () => {
    const confirm = (body: unknown, req = request) => controller.confirmManualRevocation(12, body, req);
    const credentials = [{ mqttServerId: 2, username: 'wago-controller-cc100-01' }];

    it.each([
      [{}],
      [{ credentialsRevoked: false, credentials }],
      [{ credentialsRevoked: 'true', credentials }],
      [{ credentialsRevoked: true }],
      [{ credentialsRevoked: true, credentials, extra: 1 }],
      [{ credentialsRevoked: true, credentials, force: 'yes' }],
      [{ credentialsRevoked: true, credentials: [{ ...credentials[0], password: 'x' }] }],
      [null],
    ])('rejects the body %j without touching anything', async (body) => {
      await expect(confirm(body)).rejects.toBeInstanceOf(BadRequestException);
      expect(lock.remove).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    });

    it.each([
      [{ credentialsRevoked: true, credentials }, false, 'cleanup'],
      [{ credentialsRevoked: true, credentials, force: false }, false, 'cleanup'],
      [{ credentialsRevoked: true, credentials, force: true }, true, 'force'],
    ])(
      'removes with %j in the matching mode, bound to the listed credentials, and audits one entry naming the user',
      async (body, forced, mode) => {
        service.remove.mockResolvedValue('hardware');
        await confirm(body);
        const options = { manuallyRevoked: credentials };
        expect(lock.remove).toHaveBeenCalledWith(12, expect.any(Function), forced, options);
        expect(service.remove).toHaveBeenCalledWith(12, expect.any(Function), options);
        expect(record.mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
          ['wago.manual_revocation_confirmed', 'attempted'],
          ['wago.manual_revocation_confirmed', 'succeeded'],
        ]);
        expect(record).toHaveBeenLastCalledWith(
          expect.objectContaining({
            details: { removal: mode },
            principal: { userId: 7, authenticationMethod: 'session' },
            subject: { type: 'wago.controller', id: 12 },
          }),
        );
      },
    );

    it('names the API token that confirmed it', async () => {
      service.remove.mockResolvedValue('hardware');
      await confirm({ credentialsRevoked: true, credentials: [] }, {
        user: { id: 7, authenticationMethod: 'api-token', apiTokenId: 4 },
      } as AuthenticatedRequest);
      expect(record).toHaveBeenLastCalledWith(
        expect.objectContaining({ principal: { userId: 7, authenticationMethod: 'api-token', apiTokenId: 4 } }),
      );
    });

    it('records a failed removal as failed and keeps the error', async () => {
      lock.remove.mockRejectedValue(new Error('Removal stopped'));
      await expect(confirm({ credentialsRevoked: true, credentials })).rejects.toThrow('Removal stopped');
      expect(record).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: 'wago.manual_revocation_confirmed', outcome: 'failed' }),
      );
    });

    it('reports a cleanup error after the registration is gone, but records the removal as done', async () => {
      service.remove.mockResolvedValue('hardware');
      lock.remove.mockImplementation(async (_id: number, remove) => {
        await remove(async () => undefined, {});
        throw new Error('cleanup failed');
      });
      await expect(confirm({ credentialsRevoked: true, credentials })).rejects.toThrow('cleanup failed');
      expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ outcome: 'succeeded' }));
    });

    it('does not pass a confirmation on a plain DELETE', async () => {
      service.remove.mockResolvedValue('hardware');
      await controller.removeController(12, request);
      expect((lock.remove.mock.calls[0] as unknown[])[3]).toEqual({});
      expect(service.remove).toHaveBeenCalledWith(12, expect.any(Function), {});
    });
  });

  it('records a removal as failed when the device cleanup stops before anything is deleted', async () => {
    lock.remove.mockRejectedValue(new Error('Removal stopped'));
    await expect(controller.removeController(12, request)).rejects.toThrow('Removal stopped');
    expect(service.remove).not.toHaveBeenCalled();
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'wago.unclaim', outcome: 'failed' }));
  });

  it.each(routes)('audits successful $action after the service resolves', async (route) => {
    route.service.mockImplementation(async () => {
      expect(record).toHaveBeenCalledTimes(1);
      return route.value;
    });
    await route.call();
    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: `wago.${route.action}`,
        outcome: 'succeeded',
        details: route.details,
        principal: { userId: 7, authenticationMethod: 'session' },
        subject: { type: 'wago.controller', id: 12 },
      }),
    );
    expect(JSON.stringify(record.mock.calls)).not.toContain('SECRET');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(routes)('does not claim completion when $action fails', async (route) => {
    const error = new Error('SECRET');
    route.service.mockRejectedValue(error);
    await expect(route.call()).rejects.toBe(error);
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: `wago.${route.action}`, outcome: 'failed' }),
    );
    expect(JSON.stringify(record.mock.calls)).not.toContain('SECRET');
  });

  it('rejects missing authenticated identity before mutation', async () => {
    await expect(controller.removeController(12, { body: { userId: 1 } } as AuthenticatedRequest)).rejects.toThrow();
    expect(service.remove).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it.each([0, -1])('rejects invalid controller ID %s as a client error', async (id) => {
    await expect(controller.removeController(id, request)).rejects.toBeInstanceOf(BadRequestException);
    expect(service.remove).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('reports unavailable storage separately without changing the domain result', async () => {
    record.mockResolvedValue({ status: 'unavailable' });
    service.remove.mockResolvedValue('hardware');
    await expect(controller.removeController(12, request)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith('WAGO audit storage unavailable');
  });
});
