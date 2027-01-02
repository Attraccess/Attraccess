// Limits the server enforces and the pages say beforehand.
export const MAX_OBJECTS = 64;
export const MAX_CONCURRENCY = 4;
export const MAX_TIMEOUT_MINUTES = 60;
export const MAX_MODEL_MB = 500;
export const MAX_RETENTION_DAYS = 3650;
/** Of one imported OrcaSlicer profile. */
export const MAX_PROFILE_BYTES = 256 * 1024;
/** Nozzles offered on one printer. */
export const MAX_NOZZLES = 12;
/** Filaments a manager names for one printer; more than any printer profile has. */
export const MAX_FILAMENTS_OFFERED = 1000;
/** Of the picture of the plate that is kept with a saved file. */
export const MAX_PREVIEW_BYTES = 512 * 1024;
/** As many changes without an answer as a save can name. */
export const MAX_UNANSWERED_WRITES = 100;
/** How far an object may be from the corner of the plate, in mm, and how small or large on each axis. */
export const MAX_POSITION = 10_000;
export const OBJECT_SCALE = { min: 0.001, max: 1000 };
