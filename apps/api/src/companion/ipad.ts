import { COMPANION_IPAD_PLATFORM } from '@attraccess/application-models';

/** Every device that is no iPad is a PC, also one that never said what it runs on. */
export const isIpad = (platform: string | null | undefined): boolean => platform === COMPANION_IPAD_PLATFORM;

/** Why an iPad did not lock or unlock. The texts are in `device-reason-text`. */
export const IPAD_LOCK_REASONS = {
  not_open: 'ipad_app_not_open',
  not_permitted: 'ipad_lock_not_permitted',
  override: 'ipad_override_active',
} as const;

export const isIpadLockReason = (code: string | undefined): boolean =>
  Object.values(IPAD_LOCK_REASONS).some((reason) => reason === code);
