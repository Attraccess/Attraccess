/** A resource reference as it is listed on a companion device. Extra resource fields are carried through unchanged. */
export interface CompanionDeviceResource {
  id: number;
  name: string;
  [field: string]: unknown;
}

/** A registered companion device (a desktop app that locks/unlocks a PC for a machine). */
export interface CompanionDeviceRecord {
  id: number;
  name: string;
  /** Hash of the device token. Never returned to API clients. */
  tokenHash: string;
  resources: CompanionDeviceResource[];
  locked: boolean;
  /** Seconds without input after which the lock screen signs a person out. */
  autoLogoffSeconds: number;
  lastConnection: Date;
  firstConnection: Date;
  appVersion: string | null;
}

/** The limits of `autoLogoffSeconds`: the sign-out cannot be switched off. */
export const COMPANION_AUTO_LOGOFF_SECONDS = { default: 30, min: 10, max: 3600 } as const;

/** What an administrator may change on a companion device. */
export type CompanionDeviceChanges = Partial<Pick<CompanionDeviceRecord, 'name' | 'autoLogoffSeconds'>>;

/** The resources a companion device controls through a flow node. */
export interface CompanionControlledResource {
  id: number;
  name: string;
}
