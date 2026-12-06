/** Up, up, down, down, left, right, left, right, B, A. */
export const konamiCode = [
  'arrowup',
  'arrowup',
  'arrowdown',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'arrowleft',
  'arrowright',
  'b',
  'a',
] as const;

/** Appends a pressed key to the last keys seen, keeping only as many as the Konami code is long. */
export function pushKonamiKey(recent: readonly string[], key: string): string[] {
  return [...recent, key.toLowerCase()].slice(-konamiCode.length);
}

export function isKonamiCode(recent: readonly string[]): boolean {
  return recent.length === konamiCode.length && recent.every((key, index) => key === konamiCode[index]);
}

/** Finger travel that makes a touch a swipe, and the most a tap may move. */
export const swipeMinPx = 40;
export const tapMaxPx = 10;
const gestureMaxMs = 800;

/**
 * Turns a finished one-finger touch into a Konami key, so the code also works on phones: swipes are the arrows,
 * and two taps after them are B and A. Returns null for anything else (slow drags, diagonal moves, long presses).
 */
export function touchToKonamiKey(dx: number, dy: number, durationMs: number, recent: readonly string[]): string | null {
  if (durationMs > gestureMaxMs) return null;
  const distance = Math.hypot(dx, dy);
  if (distance <= tapMaxPx) return recent.at(-1) === 'b' ? 'a' : 'b';
  if (distance < swipeMinPx) return null;
  if (Math.abs(dy) > Math.abs(dx) * 1.5) return dy < 0 ? 'arrowup' : 'arrowdown';
  if (Math.abs(dx) > Math.abs(dy) * 1.5) return dx < 0 ? 'arrowleft' : 'arrowright';
  return null;
}
