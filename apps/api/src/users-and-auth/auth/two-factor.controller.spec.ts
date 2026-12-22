import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { EffectivePermissionsGuard, SessionOnlyGuard } from '@attraccess/plugins-backend-sdk';
import { TwoFactorController } from './two-factor.controller';
import { TwoFactorPolicy } from './two-factor.dto';

describe('TwoFactorController policy', () => {
  it.each(['getPolicy', 'setPolicy'] as const)('%s needs system.settings.manage', (route) => {
    const canActivate = (...permissions: string[]) =>
      new EffectivePermissionsGuard(new Reflector()).canActivate(
        new ExecutionContextHost(
          [{ user: { id: 1, effectivePermissions: new Set(permissions) } }],
          TwoFactorController,
          TwoFactorController.prototype[route],
        ),
      );
    expect(() => canActivate('users.update', 'users.read')).toThrow('Insufficient permissions');
    expect(canActivate('system.settings.manage')).toBe(true);
    expect(Reflect.getMetadata(GUARDS_METADATA, TwoFactorController.prototype[route])).toContain(SessionOnlyGuard);
  });

  it('hands the change on with who made it', async () => {
    const service = { setPolicy: jest.fn() };
    const controller = new TwoFactorController(service as never);
    const request = { user: { id: 1, authenticationMethod: 'session' }, headers: {} };
    await expect(controller.setPolicy(request as never, { policy: TwoFactorPolicy.REQUIRED_FOR_ALL })).resolves.toEqual(
      {
        policy: 'required_for_all',
      },
    );
    expect(service.setPolicy).toHaveBeenCalledWith(
      'required_for_all',
      expect.objectContaining({ actor: expect.objectContaining({ id: 1 }) }),
    );
  });
});
