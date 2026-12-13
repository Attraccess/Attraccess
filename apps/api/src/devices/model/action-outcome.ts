// What an action's outcome means for the control node, and how the parts of one node add up.
import type { DeviceAction, DeviceActionOutcome } from '@attraccess/plugins-backend-sdk';

/** Worst first: nothing happened for sure, then the device said no, then nobody knows. */
const SEVERITY: Record<DeviceActionOutcome, number> = {
  refused: 5,
  unreachable: 4,
  rejected: 3,
  unconfirmed: 2,
  sent: 1,
  confirmed: 0,
};

export const worstOutcome = (outcomes: readonly DeviceActionOutcome[]): DeviceActionOutcome =>
  outcomes.reduce(
    (worst, outcome) => (SEVERITY[outcome] > SEVERITY[worst] ? outcome : worst),
    outcomes[0] ?? 'refused',
  );

/** An action that could have been confirmed and was only sent was not confirmed. */
export const judgedOutcome = (action: DeviceAction, outcome: DeviceActionOutcome): DeviceActionOutcome =>
  outcome === 'sent' && action.confirms ? 'unconfirmed' : outcome;

export const isDone = (outcome: DeviceActionOutcome): boolean => outcome === 'confirmed' || outcome === 'sent';
