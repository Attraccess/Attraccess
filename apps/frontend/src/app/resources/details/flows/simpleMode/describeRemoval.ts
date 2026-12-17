import type { SimpleFlowRemoval } from '@attraccess/application-models';
import type { TFunction } from '@attraccess/plugins-frontend-ui';

/** Settings that simple mode writes itself: a changed value goes back to the wizard's, the setting stays. */
const RESET_BY_SIMPLE_MODE = new Set(['checkCurrent', 'identifier', 'reason']);

/**
 * One thing that simple mode removes, in plain words. `typeName` is how the editor calls a node type, `settingName`
 * how it calls a setting of a node.
 */
export function describeRemoval(
  removal: SimpleFlowRemoval,
  typeName: (nodeType: string) => string,
  nodeName: (nodeId: string) => string,
  settingName: (setting: string) => string,
  t: TFunction,
): string {
  if (removal.kind === 'edge') {
    return t('mode.removal.edge', { source: nodeName(removal.source), target: nodeName(removal.target) });
  }
  const type = typeName(removal.nodeType);
  const suffix = removal.label ? '' : 'NoLabel';
  const values = { type, label: removal.label ?? '' };
  if (removal.kind === 'node') return t(`mode.removal.node${suffix}`, values);
  if (removal.setting === 'failureBehavior') return t(`mode.removal.failureBehavior${suffix}`, values);
  const kind = RESET_BY_SIMPLE_MODE.has(removal.setting) ? 'reset' : 'setting';
  return t(`mode.removal.${kind}${suffix}`, { ...values, setting: settingName(removal.setting) });
}
