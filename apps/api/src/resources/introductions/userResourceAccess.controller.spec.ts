import { createMock } from '@golevelup/ts-jest';
import { type AuthenticatedRequest, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import type { UserResourceAccessDto } from './dtos/user-resource-access.dto';
import { UserIntroductionsController } from './userIntroductions.controller';
import { UserResourceAccessController } from './userResourceAccess.controller';
import type { UserResourceAccessService } from './userResourceAccess.service';

describe.each([
  { route: UserIntroductionsController, handler: UserIntroductionsController.prototype.getMany },
  { route: UserResourceAccessController, handler: UserResourceAccessController.prototype.get },
])('permissions of $route.name', ({ route, handler }) => {
  const guard = new EffectivePermissionsGuard(new Reflector());
  const activate = (permissions: string[]) =>
    guard.canActivate(
      new ExecutionContextHost([{ user: { id: 1, effectivePermissions: new Set(permissions) } }], route, handler),
    );

  it.each(['resources.update', 'resources.access.manage'])('lets %s alone in', (permission) => {
    expect(activate([permission])).toBe(true);
  });

  it('refuses a viewer who may only read users and resources', () => {
    expect(() => activate(['users.read', 'resources.read'])).toThrow(ForbiddenException);
  });
});

describe('UserResourceAccessController', () => {
  it('asks for the user of the route as the signed-in user', async () => {
    const access: UserResourceAccessDto = { mayUseEveryResource: false, groups: [], resources: [] };
    const service = createMock<UserResourceAccessService>();
    service.getAccess.mockResolvedValue(access);
    const request = createMock<AuthenticatedRequest>({ user: { id: 1 } });

    await expect(new UserResourceAccessController(service).get(7, request)).resolves.toBe(access);

    expect(service.getAccess).toHaveBeenCalledTimes(1);
    expect(service.getAccess.mock.calls[0][0]).toBe(7);
    expect(service.getAccess.mock.calls[0][1]).toBe(request.user);
  });
});
