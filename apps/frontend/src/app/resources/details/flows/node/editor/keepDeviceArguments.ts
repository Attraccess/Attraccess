type Data = Record<string, unknown>;

const DEPENDS_ON = ['provider', 'deviceId', 'action', 'event'];
const isArgument = (name: string) => name.startsWith('arg_') || name.startsWith('filter_');

/**
 * Saved arguments and filters that the device no longer describes stay with the node as long as it still runs the same
 * action or event: a plugin update may take an argument away for a while, and its value must not get lost.
 */
export function keepDeviceArguments(nodeType: string, saved: Data, next: Data): Data {
  if (!nodeType.includes('.device.') || DEPENDS_ON.some((name) => saved[name] !== next[name])) return next;
  const kept = Object.entries(saved).filter(([name]) => isArgument(name) && !Object.hasOwn(next, name));
  return kept.length > 0 ? { ...Object.fromEntries(kept), ...next } : next;
}
