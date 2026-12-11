import { isActive, type CommissioningSessionView } from './api';
import type { FlowStep } from './StepIndicator';

/**
 * The step the indicator shows and the view key the focus follows (CommissioningFlow): every session and outcome is its
 * own view, and so is the Bluetooth step after the code, so focus moves to its heading.
 */
export function flowStep(
  session: Pick<CommissioningSessionView, 'id' | 'state'> | null,
  bluetooth = false,
): { step: FlowStep; view: string } {
  if (!session) return { step: 'code', view: bluetooth ? 'bluetooth' : 'code' };
  const step: FlowStep = session.state === 'succeeded' ? 'finish' : 'progress';
  const failed = !isActive(session) && session.state !== 'succeeded';
  return { step, view: failed ? `failure-${session.id}` : `${step}-${session.id}` };
}
