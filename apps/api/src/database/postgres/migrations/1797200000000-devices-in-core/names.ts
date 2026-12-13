// Readable names and valid keys for what the migration creates.

const MAX_NAME = 200;

/** The first characters of a text. Never half of an emoji: PostgreSQL refuses such a text. */
export const cut = (text: string, length: number): string => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');

/** `name`, or `name 2`, `name 3`… when it is taken. */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  const base = cut(name, MAX_NAME);
  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? '' : ` ${index}`;
    const candidate = `${cut(base, MAX_NAME - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Letters, digits and `_`, starting with a letter. */
export function uniqueKey(name: string, taken: ReadonlySet<string>, length = 60): string {
  const plain = name
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = (/^[A-Za-z]/.test(plain) ? plain : `value_${plain}`).slice(0, length).replace(/_+$/, '');
  for (let index = 1; ; index += 1) {
    const candidate = index === 1 ? base : `${base}_${index}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A short piece of text for a name: one line, and expressions without their braces. */
export function shortText(text: string, length: number): string {
  const line = text
    .replace(/\{\{\{?[#~]?\s*([\s\S]*?)\s*~?\}?\}\}/g, '{$1}')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > length ? `${cut(line, length - 1)}…` : line;
}
