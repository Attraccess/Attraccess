// File names that are safe on the server and on every printer. Umlauts stay.
const MAX_NAME_BYTES = 180;

/** Null when nothing usable is left or the type is not one of `extensions` (longest first). */
export function safeFileName(input: string, extensions: readonly string[]): string | null {
  const base = input.normalize('NFC').split(/[\\/]/).pop() ?? '';
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim();
  const extension = extensions.find((candidate) => cleaned.toLowerCase().endsWith(candidate));
  if (!extension || cleaned.length === extension.length) return null;
  let stem = cleaned.slice(0, -extension.length);
  const limit = MAX_NAME_BYTES - Buffer.byteLength(extension);
  while (Buffer.byteLength(stem) > limit) stem = stem.slice(0, -1);
  return `${stem.trimEnd()}${cleaned.slice(-extension.length)}`;
}
