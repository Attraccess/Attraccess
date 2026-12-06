/**
 * Whether this browser has unlocked the hidden Windows 98 design (see win98/index.css). The Konami code unlocks it
 * for good: from then on the design picker offers it after light, dark and system.
 */
export const win98UnlockedKey = 'attraccess-win98-unlocked';

export function readWin98Unlocked(): boolean {
  try {
    return localStorage.getItem(win98UnlockedKey) === 'true';
  } catch {
    return false;
  }
}

export function writeWin98Unlocked() {
  try {
    localStorage.setItem(win98UnlockedKey, 'true');
  } catch {
    // The design stays unlocked for this visit when storage is blocked.
  }
}
