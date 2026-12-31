import { COMPANION_IPAD_PLATFORM, IPAD_REASONS } from '@attraccess/application-models';

/** Every device that is no iPad is a PC, also one that never said what it runs on. */
export const isIpad = (platform: string | null | undefined): boolean => platform === COMPANION_IPAD_PLATFORM;

const LOCK_REASONS: readonly string[] = [IPAD_REASONS.notOpen, IPAD_REASONS.notPermitted, IPAD_REASONS.override];

/** Whether an iPad kept a session from changing. */
export const isIpadLockReason = (code: string | undefined): boolean => LOCK_REASONS.includes(code ?? '');
