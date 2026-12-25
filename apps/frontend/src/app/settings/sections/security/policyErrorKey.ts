/**
 * The text for a refused password policy change. The fields already keep every single value in its range, so a 400
 * means that the lengths contradict each other, possibly only together with a role's override.
 */
export function policyErrorKey(error: unknown): string {
  return (error as { status?: number } | undefined)?.status === 400
    ? 'errorToast.lengthConflict'
    : 'errorToast.description';
}
