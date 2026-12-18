import type { DeviceActionOutcome } from '@attraccess/react-query-client';

/**
 * How an action's outcome is coloured, on the device page and when it is tried in the form. `refused`: Attraccess did
 * not send it (such as a guard or an input that is not valid), which is a warning, not a failure of the device.
 */
export const ACTION_OUTCOME_STATUS: Readonly<
  Record<`${DeviceActionOutcome}`, 'success' | 'accent' | 'warning' | 'danger'>
> = {
  confirmed: 'success',
  sent: 'accent',
  unconfirmed: 'warning',
  refused: 'warning',
  rejected: 'danger',
  unreachable: 'danger',
};
