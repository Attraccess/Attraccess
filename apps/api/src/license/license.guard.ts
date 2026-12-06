import { Injectable, CanActivate, ExecutionContext, ForbiddenException, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LicenseError, LicenseModuleType, LicenseService } from './license.service';
import { LicenseRefusedException } from './license-refused.exception';

export const REQUIRE_LICENSE_MODULE_KEY = 'requireLicenseModule';
export const SKIP_LICENSE_CHECK_KEY = 'skipLicenseCheck';

@Injectable()
export class LicenseGuard implements CanActivate {
  private readonly logger = new Logger(LicenseGuard.name);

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
