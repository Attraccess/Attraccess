/** Which sections the page shows follows how many people are selected. */
export type SelectionMode = 'everyone' | 'one' | 'several';

export function selectionModeOf(userIds: number[]): SelectionMode {
  if (userIds.length === 0) return 'everyone';
  return userIds.length === 1 ? 'one' : 'several';
}
