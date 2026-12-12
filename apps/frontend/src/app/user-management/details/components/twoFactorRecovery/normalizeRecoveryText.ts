/**
 * An administrator's reason or note as the server stores and counts it (admin-recovery.service `cleanText`): runs of
 * control characters and whitespace become one space, the ends are trimmed, and the length counts code points.
 */
export function normalizeRecoveryText(text: string): { text: string; length: number } {
  // eslint-disable-next-line no-control-regex
  const normalized = text.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
  return { text: normalized, length: [...normalized].length };
}
