import { isActive, type CommissioningSessionView } from './api';
import type { FlowStep } from './StepIndicator';

/** Where a checked code waits before a session exists: the choice of transport, then the Bluetooth step. */
export type PendingView = 'transport' | 'bluetooth';

/**
 * The step the indicator shows and the view key the focus follows (CommissioningFlow): every session and outcome is its
 * own view, and so are the transport choice and the Bluetooth step after the code, so focus moves to each heading.
 */
export function flowStep(
  session: Pick<CommissioningSessionView, 'id' | 'state'> | null,
  prepared: boolean,
  pending: PendingView | null = null,
): { step: FlowStep; view: string } {
  if (!session) {
    const step: FlowStep = prepared ? 'code' : 'prepare';
    return { step, view: prepared && pending ? pending : step };
  }
  const step: FlowStep = session.state === 'succeeded' ? 'finish' : 'progress';
  const failed = !isActive(session) && session.state !== 'succeeded';
  return { step, view: failed ? `failure-${session.id}` : `${step}-${session.id}` };
}
