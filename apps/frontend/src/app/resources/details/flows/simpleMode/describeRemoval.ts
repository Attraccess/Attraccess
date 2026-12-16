import type { SimpleFlowRemoval } from '@attraccess/application-models';
import type { TFunction } from '@attraccess/plugins-frontend-ui';

/** One thing that simple mode removes, in plain words. `typeName` is how the editor calls a node type. */
export function describeRemoval(
  removal: SimpleFlowRemoval,
  typeName: (nodeType: string) => string,
  nodeName: (nodeId: string) => string,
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
  return t(`mode.removal.setting${suffix}`, { ...values, setting: removal.setting });
}
