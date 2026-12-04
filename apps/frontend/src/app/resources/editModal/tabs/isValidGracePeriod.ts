/** The API takes whole seconds from 0 to a day; an emptied field is NaN. */
export function isValidGracePeriod(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= 86400;
}
