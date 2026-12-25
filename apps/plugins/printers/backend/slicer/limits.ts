export const MAX_PROJECTS_PER_USER = 50;
export const MAX_QUEUED_JOBS_PER_USER = 3;
export const MAX_OBJECTS = 64;
/** Of all objects on a plate together. */
export const MAX_TRIANGLES = 1_500_000;
export const MAX_PREVIEW_BYTES = 512 * 1024;
export const DEFAULT_CONCURRENCY = 1;
export const DEFAULT_TIMEOUT_MINUTES = 10;
export const DEFAULT_MAX_MODEL_MB = 100;
export const DEFAULT_RETENTION_DAYS = 90;
export const MAX_CONCURRENCY = 4;
export const MAX_TIMEOUT_MINUTES = 60;
export const MAX_MODEL_MB = 500;

/** What a compressed model may unpack to. */
export const unpackedLimit = (maxModelMb: number): number => Math.min(maxModelMb * 5, 1024) * 1024 * 1024;
