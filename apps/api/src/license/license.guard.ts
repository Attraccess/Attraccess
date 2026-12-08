import { Injectable, CanActivate, ExecutionContext, ForbiddenException, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DualAuthGuard, REQUIRES_AUTH_KEY } from '@attraccess/plugins-backend-sdk';
import { LicenseError, LicenseModuleType, LicenseService } from './license.service';
import { LicenseRefusedException } from './license-refused.exception';

export const REQUIRE_LICENSE_MODULE_KEY = 'requireLicenseModule';
export const SKIP_LICENSE_CHECK_KEY = 'skipLicenseCheck';

@Injectable()
export class LicenseGuard implements CanActivate {
  private readonly logger = new Logger(LicenseGuard.name);
  /**
   * The same sign-in as `@Auth`; the auth guard's own run later in the request reuses its result. Created here, not
   * injected, so `overrideGuard(DualAuthGuard)` does not reach it: a spec that runs the real LicenseGuard on a gated
   * route signs callers in through a test `'session'` passport strategy (or overrides LicenseGuard too).
   */
  private readonly authGuard = new DualAuthGuard();

  constructor(
    private readonly licenseService: LicenseService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_LICENSE_CHECK_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (skip) {
      return true;
    }

    const module = this.reflector.getAllAndOverride<LicenseModuleType>(REQUIRE_LICENSE_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!module) {
      return true;
    }

    // Sign-in before the license: a caller who is not signed in gets 401, not the license state. Nest may run this
    // guard before the auth guards (class-level guards first, then bottom-up), so it does not rely on that order.
    // Routes without sign-in (SSO login, provisioning, payment callbacks) are checked without a user.
    const requiresAuth = this.reflector.getAllAndOverride<boolean>(REQUIRES_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiresAuth) {
      await this.authGuard.canActivate(context);
    }

    try {
      await this.licenseService.verifyLicense({ modules: [module] });
      return true;
    } catch (error) {
      // The refusal's own code: no key or an invalid key is not the same as a missing module.
      if (error instanceof LicenseError) {
        // Debug, not warn: a screen that polls a gated endpoint would log this every few seconds.
        this.logger.debug(`Blocking '${module}' request due to license: ${error.reason}`);
        throw new LicenseRefusedException(error);
      }
      // Anything else still fails closed, as before.
      throw new ForbiddenException(`This feature requires the '${module}' license module`);
    }
  }
}
