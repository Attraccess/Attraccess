/** Whatever goes through a value level by level, such as writing it as JSON, may run out of stack far below this. */
const MAX_LEVELS = 1_000;

/** Whether objects and lists nest so deep in a value that it cannot be used as a whole. */
export function nestsTooDeep(value: unknown): boolean {
  let level = [value];
  for (let depth = 0; depth <= MAX_LEVELS; depth += 1) {
    level = level.flatMap((one) => (typeof one === 'object' && one !== null ? Object.values(one) : []));
    if (level.length === 0) return false;
  }
  return true;
}

/** What a message says: the value when its text is JSON, else the text. JSON that nests too deep stays text. */
export function payloadOf(text: string): unknown {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return text;
  }
  // Each level takes two characters.
  return text.length > MAX_LEVELS * 2 && nestsTooDeep(value) ? text : value;
}
