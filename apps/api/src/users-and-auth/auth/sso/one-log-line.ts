/**
 * A text from outside (an identity provider, or anyone calling a callback) for the server log: cut, and without line
 * breaks and other control characters, so it cannot forge a log line. A query parameter can also be missing or a list.
 */
export function oneLogLine(text: unknown, maxLength = 500): string {
  return String(text)
    .slice(0, maxLength)
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
}
