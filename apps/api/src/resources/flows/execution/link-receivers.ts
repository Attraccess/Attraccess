import { FlowExecutionError } from '../errors/flow-execution.error';
import type { LinkReceiver } from '../flow-trigger-store.port';
import type { FlowExecutionOptions } from './flow-execution.types';

const namesOf = (receivers: LinkReceiver[]) => [...new Set(receivers.map(({ flow }) => `"${flow.name}"`))].join(', ');

/**
 * The receivers a "Send to flow" step hands its data to. A switched-off flow fails the run before any receiver starts.
 * A paused flow (someone edits it) takes nothing in, as no trigger starts it either: the sender goes on without it and
 * `warn` says so. In the run of a test of that flow, its tested canvas takes the data instead.
 */
export function receiversToRun(
  receivers: LinkReceiver[],
  options: FlowExecutionOptions,
  warn: (warning: string) => void,
): LinkReceiver[] {
  const switchedOff = receivers.filter(({ flow }) => !flow.enabled);
  if (switchedOff.length > 0) {
    throw new FlowExecutionError(`Cannot send to ${namesOf(switchedOff)}: the flow is switched off`);
  }
  const paused = receivers.filter(({ flow }) => flow.paused && options.testRun?.flowId !== flow.id);
  if (paused.length === 0) return receivers;
  warn(`Not sent to ${namesOf(paused)}: the flow is being edited and paused until then`);
  return receivers.filter((receiver) => !paused.includes(receiver));
}
