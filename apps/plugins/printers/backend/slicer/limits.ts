export const MAX_PROJECTS_PER_USER = 50;
export const MAX_QUEUED_JOBS_PER_USER = 3;
/** Of all objects on a plate together. */
export const MAX_TRIANGLES = 1_500_000;
export const DEFAULT_CONCURRENCY = 1;
export const DEFAULT_TIMEOUT_MINUTES = 10;
export const DEFAULT_MAX_MODEL_MB = 100;
export const DEFAULT_RETENTION_DAYS = 90;

const MB = 1024 * 1024;

/** What a compressed model may unpack to. */
export const unpackedLimit = (maxModelMb: number): number => Math.min(maxModelMb * 5, 1024) * MB;
/** The plate is written here from at most `MAX_TRIANGLES`, whatever the uploads were limited to. */
export const MAX_PLATE_BYTES = 1024 * MB;
/** Of a sliced file, as it arrives and unpacked. */
export const MAX_RESULT_BYTES = 512 * MB;
