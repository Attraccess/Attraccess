import { type AuthenticatedRequest, DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { ConnectionHelpController, SITE_TESTS_PER_MINUTE } from './connection-help.controller';
import type { ReaderSiteTestService } from './site-test.service';

describe('ConnectionHelpController', () => {
  it('limits the tests of each user', async () => {
    const run = jest.fn().mockResolvedValue({ cause: null });
    const controller = new ConnectionHelpController({ run } as unknown as ReaderSiteTestService);
    const as = (id: number) => controller.testSite({ user: { id } } as AuthenticatedRequest);

    for (let i = 0; i < SITE_TESTS_PER_MINUTE; i++) await as(1);
    await expect(as(1)).rejects.toMatchObject({ status: 429 });
    await expect(as(2)).resolves.toEqual({ cause: null });
    expect(run).toHaveBeenCalledTimes(SITE_TESTS_PER_MINUTE + 1);
  });

  it('requires resources.update', () => {
    const handler = ConnectionHelpController.prototype.testSite;
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual(
      expect.arrayContaining([DualAuthGuard, EffectivePermissionsGuard]),
    );
    const request = { user: { id: 1, effectivePermissions: new Set(['users.rfid-cards.manage']) } };
    const context = new ExecutionContextHost([request], ConnectionHelpController, handler);
    const check = () => new EffectivePermissionsGuard(new Reflector()).canActivate(context);
    expect(check).toThrow('Insufficient permissions');
    request.user.effectivePermissions.add('resources.update');
    expect(check()).toBe(true);
  });

  it('takes no address from the request', () => {
    // Only the request itself, for the user: a body or a query would let a caller scan the server's network.
    expect(ConnectionHelpController.prototype.testSite).toHaveLength(1);
  });
});
