/**
 * The module and usage-limit names a license can carry, as Attraccess checks them. `known-names.spec.ts` compares
 * these lists with the code that enforces them (the core enums and the plugin manifests), so they cannot drift.
 */
export interface KnownLicenseName {
  /** The name as it appears in the license. */
  name: string;
  /** What the name unlocks or limits, for an admin choosing it. */
  description: string;
}

/** Core modules (`LicenseModuleType` in the API) and the modules of the plugins that require a license. */
export const KNOWN_LICENSE_MODULES: readonly KnownLicenseName[] = [
  { name: 'attractap', description: 'Attractap readers' },
  { name: 'sso', description: 'Single sign-on' },
  { name: 'billing', description: 'Billing' },
  { name: 'maintenance', description: 'Maintenance' },
  { name: 'scada', description: 'Sparkplug B live feed for SCADA systems' },
  { name: 'reservations', description: 'Reservations plugin' },
  { name: 'wago', description: 'WAGO plugin' },
];

/** Usage limits (`LicenseUsageLimitType` in the API). A limit of 0 means unlimited. */
export const KNOWN_LICENSE_LIMITS: readonly KnownLicenseName[] = [
  { name: 'users', description: 'Number of users' },
  { name: 'resources', description: 'Number of resources' },
];

const MODULE_NAMES: ReadonlySet<string> = new Set(KNOWN_LICENSE_MODULES.map((entry) => entry.name));
const LIMIT_NAMES: ReadonlySet<string> = new Set(KNOWN_LICENSE_LIMITS.map((entry) => entry.name));

export const isKnownLicenseModule = (name: string): boolean => MODULE_NAMES.has(name);
export const isKnownLicenseLimit = (name: string): boolean => LIMIT_NAMES.has(name);
