// Readable names and valid keys for what the migration creates. They end in logs, the audit log and prompts, so nothing
// that can be a login gets into them.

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

/** Letters and digits without a break that are longer than names usually are. */
const isTokenWord = (word: string): boolean => word.length >= 24 || (word.length >= 16 && /\d/.test(word));
/** The address of a Zigbee device, which is long but no secret. */
const ZIGBEE_ADDRESS = /^0x[0-9a-f]{16}$/i;

function looksLikeToken(text: string): boolean {
  if (ZIGBEE_ADDRESS.test(text)) return false;
  return (text.length >= 32 && /\d/.test(text)) || text.split(/[^\p{L}\p{N}]+/u).some(isTokenWord);
}

/** A topic or address with `…` for everything that looks like a token, and for what stands before an `@`. */
const withoutTokens = (text: string): string =>
  text
    .replace(/(?<![^/\s?&=#])[^/\s?&=#]*@/g, '…@')
    .replace(/[^/\s?&=#.{}]+/g, (part) => (looksLikeToken(part) ? '…' : part))
    .replace(/…(?:\.…)+/g, '…');

/** An expression without the texts in it: they are sent, so they can be anything. */
export const withoutTexts = (expression: string): string =>
  expression.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '…');

/** A short piece of a topic or address for a name: one line, expressions without their braces, and no tokens. */
export function shortText(text: string, length: number): string {
  const line = withoutTokens(
    text.replace(/\{\{\{?[#~]?\s*([\s\S]*?)\s*~?\}?\}\}/g, (_all, inner: string) => `{${withoutTexts(inner)}}`),
  )
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > length ? `${cut(line, length - 1)}…` : line;
}

const COMMAND =
  /^(on|off|true|false|0|1|yes|no|toggle|open|close|stop|lock|unlock|start|pause|resume|up|down|enable|disable|press|reset)$/i;

/** A message that is only a common command, which says what an action does; null for any other, which can hold a login. */
export const commandWord = (message: string): string | null => {
  const word = message.trim();
  return COMMAND.test(word) ? word : null;
};
