import type { ServerSettingsDto, UpdateServerSettingsDto } from '@attraccess/react-query-client';

export const BYTES_PER_MB = 1024 * 1024;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The limits the API checks (UpdateServerSettingsDto). */
export const SERVER_SETTING_LIMITS = {
  maxFileSizeBytes: { min: 1024, max: 100 * BYTES_PER_MB },
  imageCacheMaxAgeDays: { min: 0, max: 365 },
  sessionCookieMaxAgeMs: { min: 5 * 60 * 1000, max: 400 * MS_PER_DAY },
} as const;

/** Whether the API accepts `value` for a number setting. An emptied field (NaN) is not accepted. */
export function isWithinLimits(key: keyof typeof SERVER_SETTING_LIMITS, value: number): boolean {
  const { min, max } = SERVER_SETTING_LIMITS[key];
  return value >= min && value <= max;
}

/** Only the edited values that differ from the saved ones: PATCH semantics, an untouched setting is never restated. */
export function changedServerSettings(
  saved: ServerSettingsDto | undefined,
  draft: UpdateServerSettingsDto,
): UpdateServerSettingsDto {
  if (!saved) return {};
  return Object.fromEntries(
    Object.entries(draft).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(saved[key as keyof ServerSettingsDto]),
    ),
  );
}

/** A stored amount in the larger unit the form shows, with the three decimals a number field displays. */
export const toShownUnit = (stored: number, unit: number): number => Math.round((stored / unit) * 1000) / 1000;

/**
 * The stored amount for a number typed in the larger unit. The number shown for the saved amount gives exactly that
 * amount back, so leaving a rounded field (5,000,000 bytes shown as 4.768 MB) is not an edit.
 */
export const fromShownUnit = (shown: number, unit: number, saved: number): number =>
  shown === toShownUnit(saved, unit) ? saved : Math.round(shown * unit);
