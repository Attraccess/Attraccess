/** Refuses (throws) a license key that is not valid for the given application URL; null means the stored one. */
export type LicenseKeyCheck = (licenseKey: string, url: string | null) => Promise<void>;

/** Whether the stored license keys together give a valid license. */
export type StoredLicenseCheck = () => Promise<boolean>;
