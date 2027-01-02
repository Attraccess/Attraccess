import { LicenseError, type LicenseService } from './license.service';

/**
 * A license that grants everything, for services that ask about their module. A test takes a module away with
 * `missing.add(...)`, or lets the check itself fail (the database is away) with `failure`.
 */
export function licenseStub() {
  const stub = {
    missing: new Set<string>(),
    failure: undefined as Error | undefined,
    service: {
      verifyLicense: async ({ modules = [] }: { modules?: string[] } = {}) => {
        if (stub.failure) throw stub.failure;
        const missing = modules.filter((module) => stub.missing.has(module));
        if (missing.length > 0) throw new LicenseError(`not licensed: ${missing.join(', ')}`);
      },
    } as unknown as LicenseService,
  };
  return stub;
}
