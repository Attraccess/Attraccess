import type { SimpleFlowAction } from '@attraccess/application-models';

export type Phase = 'start' | 'end';

/**
 * The action a phase starts with: on at the start and off at the end; failing that "set", which takes its switch as an
 * argument. Nothing otherwise: the admin picks.
 */
export function defaultActionKey(phase: Phase, actionKeys: readonly string[]): string | null {
  const preferred = phase === 'start' ? 'on' : 'off';
  if (actionKeys.includes(preferred)) return preferred;
  return actionKeys.includes('set') ? 'set' : null;
}

/** The name of an argument that is a plain on/off switch, when the action has exactly one. */
export function switchArgumentOf(properties: Record<string, { type?: string }>): string | null {
  const switches = Object.entries(properties).filter(
    ([name, property]) => name.startsWith('arg_') && property.type === 'boolean',
  );
  const arguments_ = Object.keys(properties).filter((name) => name.startsWith('arg_'));
  return switches.length === 1 && arguments_.length === 1 ? switches[0][0].slice('arg_'.length) : null;
}

/** Fills in the switch argument of a "set" action: on (true) at the start, off (false) at the end. */
export function withDefaultSwitch(
  phase: Phase,
  action: SimpleFlowAction,
  properties: Record<string, { type?: string }>,
): SimpleFlowAction {
  const name = action.action === 'set' ? switchArgumentOf(properties) : null;
  return name && action.args[name] === undefined
    ? { ...action, args: { ...action.args, [name]: phase === 'start' } }
    : action;
}
