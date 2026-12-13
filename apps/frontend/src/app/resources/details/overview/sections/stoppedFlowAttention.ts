import type { ResourceFlowSummaryDto } from '@attraccess/react-query-client';
import type { SectionAttentionItem } from '../model/types';

interface Wording {
  t: (key: string, params?: Record<string, string | number>) => string;
  pathOf: (flowId: number) => string;
}

/** The Settings section's items: every flow that runs nothing until somebody repairs it. */
export function stoppedFlowAttention(
  flows: readonly Pick<ResourceFlowSummaryDto, 'id' | 'name' | 'stopped'>[],
  { t, pathOf }: Wording,
): SectionAttentionItem[] {
  return flows
    .filter((flow) => flow.stopped !== null)
    .map((flow) => ({
      id: `stopped-flow-${flow.id}`,
      severity: 'danger',
      title: t('settings.stoppedFlow.title', { name: flow.name }),
      detail: t('settings.stoppedFlow.detail'),
      action: { label: t('settings.stoppedFlow.action'), href: pathOf(flow.id) },
    }));
}
