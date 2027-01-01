/**
 * A text from outside (an identity provider, or anyone calling a callback) for the server log: cut, and without line
 * breaks and other control characters, so it cannot forge a log line.
 */
export function oneLogLine(text: string, maxLength = 500): string {
  return text.slice(0, maxLength).replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
}
