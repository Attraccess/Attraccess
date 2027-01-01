import { SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { LicenseModuleType } from './license.service';
import { LicenseGuard, REQUIRE_LICENSE_MODULE_KEY, SKIP_LICENSE_CHECK_KEY } from './license.guard';

/** `balena` is no license key module: it is added on Balena devices (see `mergeLicenses`). */
export const RequiresLicense = (module: LicenseModuleType | 'balena') => {
  return applyDecorators(SetMetadata(REQUIRE_LICENSE_MODULE_KEY, module), UseGuards(LicenseGuard));
};

export const SkipLicenseCheck = () => SetMetadata(SKIP_LICENSE_CHECK_KEY, true);
