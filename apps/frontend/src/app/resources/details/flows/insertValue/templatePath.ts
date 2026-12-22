export type PathSegment = string | number;

/** A segment Handlebars reads as a plain name; anything else is written as a segment literal `[...]`. */
const PLAIN_SEGMENT = /^[A-Za-z_$][\w$-]*$/;

/**
 * First segments Handlebars reads as a literal (`true`, `null`) or as a function (`json`, `if`) instead of a value.
 * Written as `this.[name]` they are read as values.
 */
const RESERVED_FIRST_SEGMENTS = new Set([
  'true',
  'false',
  'null',
  'undefined',
  'this',
  'else',
  'as',
  'if',
  'unless',
  'each',
  'with',
  'lookup',
  'log',
  'helperMissing',
  'blockHelperMissing',
  'json',
]);

function formatSegment(segment: PathSegment): string | null {
  const text = String(segment);
  if (PLAIN_SEGMENT.test(text)) return text;
  // A segment literal ends at the first `]` and cannot be empty.
  if (text === '' || text.includes(']')) return null;
  return `[${text}]`;
}

/**
 * The path of a value in the template syntax of the flow engine (Handlebars): `user.name`, `items.[0].id`,
 * `payload.[my key]`. Null when a key cannot be written as a path at all (it is empty or holds `]`).
 */
export function formatTemplatePath(segments: readonly PathSegment[]): string | null {
  if (segments.length === 0) return null;
  const parts: string[] = [];
  for (const segment of segments) {
    const part = formatSegment(segment);
    if (part === null) return null;
    parts.push(part);
  }
  if (RESERVED_FIRST_SEGMENTS.has(String(segments[0]))) parts[0] = `this.[${String(segments[0])}]`;
  return parts.join('.');
}

/** The expression that inserts the value at `path` when the flow runs. */
export const templateExpression = (path: string): string => `{{${path}}}`;
