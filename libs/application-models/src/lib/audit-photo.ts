/** The cameras of an iPad that take a photo after a wrong PIN. */
export const PIN_PHOTO_CAMERAS = ['front', 'back'] as const;
export type PinPhotoCamera = (typeof PIN_PHOTO_CAMERAS)[number];

/** Why there is no photo, as the iPad says it. */
export const PIN_PHOTO_PROBLEMS = [
  'no_permission',
  'no_camera',
  'in_use',
  'app_closed',
  'limit_reached',
  'still_capturing',
  'too_slow',
  'failed',
] as const;
export type PinPhotoProblem = (typeof PIN_PHOTO_PROBLEMS)[number];

/** All reasons an audit entry can show: also what only the server can know. */
export const AUDIT_PHOTO_REASONS = [
  ...PIN_PHOTO_PROBLEMS,
  /** Photos were switched off before this one arrived. */
  'switched_off',
  'never_arrived',
  'file_missing',
] as const;
export type AuditPhotoReason = (typeof AUDIT_PHOTO_REASONS)[number];

export const AUDIT_PHOTO_STATES = ['waiting', 'stored', 'missing'] as const;
export type AuditPhotoState = (typeof AUDIT_PHOTO_STATES)[number];

/** Whether the app on an iPad may use the camera; `none`: the iPad has no camera. */
export const CAMERA_ACCESS = ['allowed', 'denied', 'undecided', 'none'] as const;
export type CameraAccess = (typeof CAMERA_ACCESS)[number];

/** Longest edge of a stored photo, in pixels. */
export const AUDIT_PHOTO_MAX_EDGE = 1280;
/** Largest photo the server reads. */
export const AUDIT_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** One photo of an audit entry, or why there is none. */
export interface AuditPhotoRecord {
  /** Of the audit entry. */
  operationId: string;
  camera: PinPhotoCamera;
  deviceId: number;
  state: AuditPhotoState;
  reason: AuditPhotoReason | null;
  filename: string | null;
  size: number | null;
  uploadUntil: Date | null;
  recordedAt: Date;
}
