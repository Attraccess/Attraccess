// Client-side helpers for the rotating device enrollment code. Alphabet, normalisation and display
// form come from @attraccess/shared, the same code the API uses.
import { ENROLLMENT_CODE_ALPHABET, ENROLLMENT_CODE_LENGTH, normalizeEnrollmentCode } from '@attraccess/shared';

export { formatEnrollmentCode, normalizeEnrollmentCode } from '@attraccess/shared';

/** What the code boxes hold: upper case, without the display hyphen or whitespace. Not validated. */
export function cleanCodeInput(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * What the code boxes show for a code from a link (`?enroll=`): like typed input, only the code's own characters.
 * A character outside the alphabet is dropped instead of filling a box the admin could not type, so a link with a
 * wrong code (`000000`) leaves empty boxes.
 */
export function presetCodeInput(input: string): string {
  return [...cleanCodeInput(input)]
    .filter((char) => ENROLLMENT_CODE_ALPHABET.includes(char))
    .join('')
    .slice(0, ENROLLMENT_CODE_LENGTH);
}

/** Query parameter of the link a device (or its QR code) points to: `<app URL>/?enroll=CODE`. */
export const DEVICE_ENROLLMENT_PARAM = 'enroll';

/**
 * Reads a code from scanned QR content: an enroll link (`…/?enroll=CODE`) or the bare code.
 * Returns null for anything else.
 */
export function enrollmentCodeFromScan(rawValue: string): string | null {
  const bare = normalizeEnrollmentCode(rawValue);
  if (bare) return bare;
  try {
    const linked = new URL(rawValue).searchParams.get(DEVICE_ENROLLMENT_PARAM);
    return linked ? normalizeEnrollmentCode(linked) : null;
  } catch {
    return null;
  }
}
