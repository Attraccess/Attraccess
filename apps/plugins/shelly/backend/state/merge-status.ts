// `NotifyStatus` carries only what changed. A field it leaves out is unchanged; null means the device no longer has it.
type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The known status with a partial one applied; neither input is changed. */
export function mergeStatus(known: Fields, changes: Fields): Fields {
  const merged = { ...known };
  for (const [key, change] of Object.entries(changes)) {
    const before = merged[key];
    Object.defineProperty(merged, key, {
      value: isRecord(before) && isRecord(change) ? mergeStatus(before, change) : change,
      configurable: true,
      enumerable: true,
      writable: true,
    });
  }
  return merged;
}
