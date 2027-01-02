// Small readers for untrusted values that printers send.
export const asNumber = (value: unknown): number | null => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
};

export const asText = (value: unknown, maxLength = 200): string | null =>
  typeof value === 'string' && value.length > 0 ? value.slice(0, maxLength) : null;

export const asObject = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

export const clampPercent = (value: number | null): number | null =>
  value === null ? null : Math.min(100, Math.max(0, Math.round(value)));

/** The last segment of a path as printers write them. */
export const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
