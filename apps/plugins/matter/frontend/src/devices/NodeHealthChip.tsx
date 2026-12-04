import type { MatterNodeSummary } from './api';
import { HealthChip } from './HealthChip';
import { ReachabilityChip } from './ReachabilityChip';

/** The node's health; the plain reachability flag when the backend reports no health (an older plugin backend). */
export function NodeHealthChip({ node }: Readonly<{ node: Pick<MatterNodeSummary, 'health' | 'reachable'> }>) {
  return node.health ? <HealthChip state={node.health.state} /> : <ReachabilityChip reachable={node.reachable} />;
}
