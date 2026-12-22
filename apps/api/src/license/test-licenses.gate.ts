import type { AppConfigType } from '../config/app.config';

/**
 * Build-time gate for TEST license keys: keys signed with the committed, public TEST key pair (see
 * test-only-worthless-license-public-key.ts). Webpack's DefinePlugin sets it to `true` only in `api:build:development`,
 * which `pnpm serve` runs (apps/api/webpack.config.js), and to `false` in every other webpack build. Undefined (Jest,
 * ts-node) counts as off.
 *
 * There is no runtime switch on purpose: an environment variable or flag could be set on a released image. Released
 * builds contain neither the gated code below nor the TEST key.
 */
declare const __ATTRACCESS_TEST_LICENSES__: boolean | undefined;

/**
 * Whether this build accepts TEST license keys. For decisions and logs only: code that must not reach released bundles
 * (the TEST key) sits behind the literal check in {@link acceptedLicensePublicKeys}, which webpack evaluates and drops.
 */
export const ACCEPTS_TEST_LICENSES: boolean =
  typeof __ATTRACCESS_TEST_LICENSES__ !== 'undefined' && __ATTRACCESS_TEST_LICENSES__ === true;

/** The startup warning of a build that accepts TEST license keys. */
export const TEST_LICENSES_BUILD_WARNING =
  'Development build: accepts license keys signed with the public TEST key. Never deploy this build.';

/** The keys a license key or key list may be signed with. */
export interface LicensePublicKeys {
  /** The real Licenso key (`LICENSO_PUBLIC_KEY`). Always checked first. */
  production: string;
  /** The public TEST key; set only in development builds. A key that verifies with it is a `development` key. */
  development?: string;
}

/**
 * The public keys this build verifies license keys and key lists with: the production key, and in development builds
 * also the TEST key. The only place that reads `LICENSO_PUBLIC_KEY`.
 */
export function acceptedLicensePublicKeys(appConfig: Pick<AppConfigType, 'LICENSO_PUBLIC_KEY'>): LicensePublicKeys {
  const production = appConfig.LICENSO_PUBLIC_KEY;
  // Keep the literal condition and the `require` inside it: webpack evaluates the condition at build time and drops
  // the branch, and with it the TEST key module, from every build but `api:build:development`. A top-level import (or a
  // condition webpack cannot evaluate) would put the TEST key into released bundles.
  if (typeof __ATTRACCESS_TEST_LICENSES__ !== 'undefined' && __ATTRACCESS_TEST_LICENSES__ === true) {
    const testKey = require('./test-only-worthless-license-public-key') as {
      TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY: string;
    };
    return { production, development: testKey.TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY };
  }
  return { production };
}

/**
 * The TEST keys `pnpm serve --license` stored (setting `app/development_license_keys`), read only when this build
 * accepts them. Any other build never reads the setting, so a production build opening a development database starts
 * as if they were absent.
 */
export async function readDevelopmentLicenseKeys(
  read: () => Promise<string[]>,
  acceptsTestLicenses: boolean = ACCEPTS_TEST_LICENSES,
): Promise<string[]> {
  if (!acceptsTestLicenses) return [];
  return read();
}
