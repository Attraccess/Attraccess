// The node data of `plugin.shelly.control`, read defensively: saved flows hold whatever the editor (or an import) wrote.
import type { PluginFlowFailureBehavior } from '@attraccess/plugins-backend-sdk';
import { controlKind, type ShellyControlKind } from './kinds';

export const SHELLY_CONTROL_NODE_TYPE = 'plugin.shelly.control';

export const FAILURE_BEHAVIORS: readonly PluginFlowFailureBehavior[] = [
  'fail-flow',
  'failure-output',
  'log-and-continue',
];

/** Node data as stored: `{ deviceId, component: { kind, id }, action, failureBehavior? }`. */
export type ControlConfig = Record<string, unknown>;

export interface ControlSelection {
  deviceId: number | null;
  kind: ShellyControlKind | null;
  componentId: number | null;
  /** Only an action the selected kind offers. */
  action: string | null;
}

/** The Shelly registry id a node names, or null. Also used to find a resource's devices from its flow nodes. */
export function deviceIdOf(data: ControlConfig): number | null {
  const id = data.deviceId;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parseSelection(data: ControlConfig): ControlSelection {
  const component =
    data.component !== null && typeof data.component === 'object' ? (data.component as Record<string, unknown>) : {};
  const kind = controlKind(component.kind);
  const componentId =
    Number.isSafeInteger(component.id) && (component.id as number) >= 0 ? (component.id as number) : null;
  const action = kind?.actions.some((candidate) => candidate.id === data.action) ? (data.action as string) : null;
  return { deviceId: deviceIdOf(data), kind, componentId, action };
}

export function failureBehaviorOf(data: ControlConfig): PluginFlowFailureBehavior {
  return FAILURE_BEHAVIORS.includes(data.failureBehavior as PluginFlowFailureBehavior)
    ? (data.failureBehavior as PluginFlowFailureBehavior)
    : 'fail-flow';
}
