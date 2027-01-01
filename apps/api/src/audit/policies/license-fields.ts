/** The detail fields of the audit events about license keys and module switches. */

type Check = (value: unknown) => boolean;

const enumeration =
  (...values: string[]): Check =>
  (value) =>
    typeof value === 'string' && values.includes(value);

// Never the key itself: its fingerprint and kind only.
export const licenseKeyFields: Record<string, Check> = {
  settingKey: enumeration('app.licenseKeys'),
  licenseKeyId: (v: unknown) => typeof v === 'string' && /^[0-9a-f]{12}$/.test(v),
  licenseKeyKind: enumeration('nonProfit', 'commercial'),
};

// A key the license server added or removed: the license's id and the key's fingerprint, never the key.
export const managedLicenseKeyFields: Record<string, Check> = {
  ...licenseKeyFields,
  settingKey: enumeration('app.managedLicenseKeys'),
  licenseId: (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 100,
  origin: enumeration('license-server'),
};

export const licenseModuleFields: Record<string, Check> = {
  settingKey: enumeration('app.disabledLicenseModules'),
  licenseModule: (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(v),
  before: enumeration('{"moduleSwitch":"on"}', '{"moduleSwitch":"off"}'),
  after: enumeration('{"moduleSwitch":"on"}', '{"moduleSwitch":"off"}'),
};
