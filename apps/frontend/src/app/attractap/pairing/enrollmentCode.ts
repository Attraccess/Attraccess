// Client-side helpers for the rotating device enrollment code. Alphabet, normalisation and display
// form come from @attraccess/shared, the same code the API uses.
import { normalizeEnrollmentCode } from '@attraccess/shared';

export { formatEnrollmentCode, normalizeEnrollmentCode } from '@attraccess/shared';

/** What the code boxes hold: upper case, without the display hyphen or whitespace. Not validated. */
export function cleanCodeInput(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * What the code boxes show for a code from a link (`?enroll=`): the link's code when it is a valid one, else nothing.
 * A wrong code (`000000`, `K7P3XQ9Z`) leaves the boxes empty, so it is neither looked up on its own nor turned into
 * another code that would use up the wrong-code limit.
 */
export function presetCodeInput(input: string): string {
  return normalizeEnrollmentCode(input) ?? '';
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
