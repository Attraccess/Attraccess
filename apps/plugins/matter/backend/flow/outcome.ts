// What a command's result means for the flow node's outputs, and how the endpoints of one node add up (D3).
import type { CommandOutcomeView } from '../../shared/profiles';

export const FLOW_OUTCOMES = ['confirmed', 'rejected', 'uncertain', 'refused'] as const;
export type FlowOutcome = (typeof FLOW_OUTCOMES)[number];

/**
 * The output of one endpoint's command. Only a confirmation by the reported state is `confirmed`. Nothing sent, or a
 * device answering no (or reporting something else), is `rejected`; anything that leaves open whether the device acted
 * is `uncertain`, never retried.
 */
export function flowOutcomeOf(view: CommandOutcomeView | null): FlowOutcome {
  if (!view || view.result === null) return 'uncertain';
  switch (view.result) {
    case 'confirmed':
      return 'confirmed';
    case 'rejected':
    case 'not_sent':
    case 'contradicted':
      return 'rejected';
    default:
      return 'uncertain';
  }
}

/** Worst first: refused, then rejected, then uncertain; `confirmed` only when every endpoint confirmed. */
const SEVERITY: Record<FlowOutcome, number> = { refused: 3, rejected: 2, uncertain: 1, confirmed: 0 };

export function aggregateOutcome(outcomes: readonly FlowOutcome[]): FlowOutcome {
  if (outcomes.length === 0) return 'refused';
  return outcomes.reduce((worst, outcome) => (SEVERITY[outcome] > SEVERITY[worst] ? outcome : worst));
}
