import type { AuthenticatedRequest, PluginAuditReceipt, PluginContext } from '@attraccess/plugins-backend-sdk';
import { BadRequestException } from '@nestjs/common';
import { WagoControllerApi } from './controller';
import type { WagoService } from './service';
import type { WagoRemovalService } from './removal.service';

describe('WAGO HTTP administration audit hooks', () => {
  const record = jest.fn<Promise<PluginAuditReceipt>, [{ action: string; outcome: string }]>();
  const warn = jest.fn();
  const service = { remove: jest.fn() };
  const request = { user: { id: 7, authenticationMethod: 'session' }, body: { userId: 999 } } as AuthenticatedRequest;
  const controller = new WagoControllerApi(
    {} as WagoService,
    service as unknown as WagoRemovalService,
    { audit: { record }, logger: { warn } } as unknown as PluginContext,
  );
  beforeEach(() => {
    jest.resetAllMocks();
    record.mockResolvedValue({ status: 'recorded' });
  });

  const routes = [
    {
      action: 'unclaim',
      call: () => controller.removeController(12, request),
      service: service.remove,
      value: { leftoverLogins: [{ server: 'SECRET', username: 'SECRET' }] },
      details: {},
    },
    {
      action: 'forced_unclaim',
      call: () => controller.removeController(12, request, 'true'),
      service: service.remove,
      value: { leftoverLogins: [{ server: 'SECRET', username: 'SECRET' }] },
      details: {},
    },
  ];

  it('passes force through only when it was asked for', async () => {
    service.remove.mockResolvedValue({ leftoverLogins: [] });
    await controller.removeController(12, request);
    await controller.removeController(12, request, 'true');
    expect(service.remove.mock.calls).toEqual([
      [12, false],
      [12, true],
    ]);
    await expect(controller.removeController(12, request, 'yes')).rejects.toBeInstanceOf(BadRequestException);
    expect(service.remove).toHaveBeenCalledTimes(2);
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
    service.remove.mockResolvedValue({ leftoverLogins: [] });
    await expect(controller.removeController(12, request)).resolves.toEqual({ leftoverLogins: [] });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith('WAGO audit storage unavailable');
  });
});
