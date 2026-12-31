import type { CameraAccess } from './audit-photo';

/** A resource reference as it is listed on a companion device. Extra resource fields are carried through unchanged. */
export interface CompanionDeviceResource {
  id: number;
  name: string;
  [field: string]: unknown;
}

/** What an iPad says it runs on; every other platform is a PC. */
export const COMPANION_IPAD_PLATFORM = 'ipados';

/** Reason codes of iPads. The texts are in `device-reason-text`. */
export const IPAD_REASONS = {
  /** Why it did not lock or unlock. */
  notOpen: 'ipad_app_not_open',
  /** The same outside of a session change: the iPad does it later. */
  onceOpened: 'ipad_does_it_once_opened',
  notPermitted: 'ipad_lock_not_permitted',
  override: 'ipad_override_active',
  /** Its health while the app is not in front. */
  appClosed: 'ipad_app_closed',
} as const;

/** A registered companion device (an app that locks/unlocks a PC or an iPad for a machine). */
export interface CompanionDeviceRecord {
  id: number;
  name: string;
  /** Hash of the device token. Never returned to API clients. */
  tokenHash: string;
  resources: CompanionDeviceResource[];
  /** What it is meant to be; an iPad during a session start or stop: what that change asked of it. */
  locked: boolean;
  /** Seconds without input after which the lock screen signs a person out. */
  autoLogoffSeconds: number;
  lastConnection: Date;
  firstConnection: Date;
  appVersion: string | null;
  /** For example `win32` or `ipados`; null until the device reported it. */
  platform: string | null;
  /** iPads: whether the app could lock the iPad when it last tried; null until it said so. */
  canLock: boolean | null;
  /** iPads: whether they take photos after a wrong PIN; null until somebody chose. */
  pinPhotos: boolean | null;
  /** iPads: whether the app may use the camera; null until it said so. */
  cameraAccess: CameraAccess | null;
}

/** The limits of `autoLogoffSeconds`: the sign-out cannot be switched off. */
export const COMPANION_AUTO_LOGOFF_SECONDS = { default: 30, min: 10, max: 3600 } as const;

/** What an administrator may change on a companion device. */
export type CompanionDeviceChanges = Partial<Pick<CompanionDeviceRecord, 'name' | 'autoLogoffSeconds'>>;

/** Whether an iPad takes photos after a wrong PIN, and what decides that. It does when the first three are true. */
export interface PinPhotoSettings {
  /** The server setting that can forbid photos for all iPads. */
  allowed: boolean;
  /** The audit log records what happens on devices. Without an entry there is no photo. */
  recorded: boolean;
  /** The choice for this iPad; null until somebody chose. */
  chosen: boolean | null;
  /** The server setting for the line below the PIN field. */
  notice: boolean;
}

export const takesPinPhotos = ({ allowed, recorded, chosen }: PinPhotoSettings): boolean =>
  allowed && recorded && chosen === true;

/** The resources a companion device controls through a flow node. */
export interface CompanionControlledResource {
  id: number;
  name: string;
}
