// What each command result means for the flow node's outputs, and how the endpoints of one node add up (D3): refused
// beats rejected, rejected beats uncertain, uncertain beats confirmed.
import { COMMAND_RESULTS, type CommandOutcomeView, type CommandResultCode } from '../../shared/profiles';
import { aggregateOutcome, flowOutcomeOf, FLOW_OUTCOMES, type FlowOutcome } from './outcome';

const view = (result: CommandResultCode | null) => ({ result }) as CommandOutcomeView;

describe('Matter control outcome', () => {
  const expected: Record<CommandResultCode, FlowOutcome> = {
    confirmed: 'confirmed',
    rejected: 'rejected',
    contradicted: 'rejected',
    // Nothing was put on the air: as refused as a command refused before sending.
    not_sent: 'refused',
    unconfirmed: 'uncertain',
    uncertain: 'uncertain',
    sidecar_lost_after_acceptance: 'uncertain',
  };

  it.each(COMMAND_RESULTS.map((result) => [result, expected[result]]))('maps %s to %s', (result, outcome) => {
    expect(flowOutcomeOf(view(result))).toBe(outcome);
  });

  it('calls a command without a result, or one it does not know, uncertain', () => {
    expect(flowOutcomeOf(view(null))).toBe('uncertain');
    expect(flowOutcomeOf(null)).toBe('uncertain');
  });

  const ORDER: FlowOutcome[] = ['refused', 'rejected', 'uncertain', 'confirmed'];
  const pairs = FLOW_OUTCOMES.flatMap((a) => FLOW_OUTCOMES.map((b) => [a, b] as const));

  it.each(pairs)('adds up %s and %s to the worse one', (a, b) => {
    const worse = ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b;
    expect(aggregateOutcome([a, b])).toBe(worse);
    expect(aggregateOutcome([b, a])).toBe(worse);
  });

  it('is confirmed only when every endpoint confirmed, and refused without any', () => {
    expect(aggregateOutcome(['confirmed', 'confirmed', 'confirmed'])).toBe('confirmed');
    expect(aggregateOutcome(['confirmed', 'uncertain', 'confirmed'])).toBe('uncertain');
    expect(aggregateOutcome([])).toBe('refused');
  });
});
