import { cn, Surface } from '@heroui/react';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import { ResourceUsageSession } from '../../../usage/resourceUsageSession';
import { exampleCost } from '../../resourceBillingInfo/exampleCost';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import { ResourceStatus, useResourceStatus } from '../model/useResourceStatus';
import { useOverviewSections } from '../model/useOverviewSections';
import { SectionBody } from './SectionBody';
import { SessionCostSummary } from './SessionCostSummary';

const ACCENT: Record<ResourceStatus['kind'], string> = {
  available: 'border-l-success',
  mine: 'border-l-accent',
  inUse: 'border-l-warning',
  maintenance: 'border-l-warning',
  blocked: 'border-l-danger',
};

/** The one thing to do next: start, end, take over, finish maintenance or ask for an introduction. */
export function ActionCard() {
  const { resourceId, sections } = useOverviewSections();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const status = useResourceStatus(resourceId);
  const billing = useResourceBilling(resourceId);

  if (!resource) return null;

  return (
    // No surface fill: the form fields inside would be invisible on one (ATT-834).
    <Surface
      variant="transparent"
      className={cn(
        'flex flex-col gap-3 rounded-xl border border-l-4 border-separator p-3 sm:p-4',
        ACCENT[status?.kind ?? 'available'],
      )}
      data-cy="resource-action-card"
    >
      <ResourceUsageSession
        headerless
        resourceId={resourceId}
        resource={resource}
        data-cy="resource-usage-session"
        insufficientBalanceDesiredAmount={Math.ceil(exampleCost(billing, 10, 10)) || 10}
      />
      {/* Also while maintenance runs: the viewer's own session and its bill go on. Never someone else's. */}
      {status?.hasOwnSession && <SessionCostSummary resourceId={resourceId} />}
      {sections
        .filter((section) => section.zone === 'action' && !section.isLegacy)
        .map((section) => (
          <SectionBody key={section.key} section={section} />
        ))}
    </Surface>
  );
}
