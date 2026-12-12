import { CSSProperties, useRef } from 'react';
import { cn, Surface } from '@heroui/react';
import { pulseAttribute, useChangePulse, useMotionLevel } from '@attraccess/plugins-frontend-ui';
import { useGetOneResourceById } from '@attraccess/react-query-client';
import { ResourceUsageSession } from '../../../usage/resourceUsageSession';
import { exampleCost } from '../../resourceBillingInfo/exampleCost';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import { ResourceStatus, useResourceStatus } from '../model/useResourceStatus';
import { useOverviewSections } from '../model/useOverviewSections';
import { useHeightEaseOnChange } from '../model/useHeightEaseOnChange';
import { useKeepFocusInCard } from '../model/useKeepFocusInCard';
import { SectionBody } from './SectionBody';
import { SessionCostSummary } from './SessionCostSummary';

const ACCENT: Record<ResourceStatus['kind'], string> = {
  available: 'border-l-success',
  mine: 'border-l-accent',
  inUse: 'border-l-warning',
  maintenance: 'border-l-warning',
  blocked: 'border-l-danger',
};

// The colour the card washes in when the status changes.
const WASH: Record<ResourceStatus['kind'], string> = {
  available: 'var(--success)',
  mine: 'var(--accent)',
  inUse: 'var(--warning)',
  maintenance: 'var(--warning)',
  blocked: 'var(--danger)',
};

/** The one thing to do next: start, end, take over, finish maintenance or ask for an introduction. */
export function ActionCard() {
  const { resourceId, sections } = useOverviewSections();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const status = useResourceStatus(resourceId);
  const billing = useResourceBilling(resourceId);
  const { level } = useMotionLevel();
  const kind = status?.kind;
  // A status change while the card is open: border recolours (all levels), then one wash, the body crossfades and the
  // height eases (Calm and Full). Never on first render, which is why the count starts at 0.
  const changes = useChangePulse(kind);
  const pulse = pulseAttribute(changes);
  const frame = useRef<HTMLDivElement>(null);
  useHeightEaseOnChange(frame, kind, level !== 'off');
  useKeepFocusInCard(frame, kind);

  if (!resource) return null;

  return (
    <div ref={frame} tabIndex={-1} className="outline-none" data-cy="resource-action-card-frame">
      {/* No surface fill: the form fields inside would be invisible on one (ATT-834). */}
      <Surface
        variant="transparent"
        className={cn(
          'motion-border motion-wash relative flex flex-col gap-3 rounded-xl border border-l-4 border-separator p-3 sm:p-4',
          ACCENT[kind ?? 'available'],
        )}
        style={{ '--wash': WASH[kind ?? 'available'] } as CSSProperties}
        data-pulse={pulse}
        // ATT-1573 experimental sheen: remove after live review
        data-sheen={kind === 'mine' || kind === 'inUse' ? 'true' : undefined}
        data-cy="resource-action-card"
      >
        <div className={cn('flex flex-col gap-3', pulse && 'motion-fade-in')} data-pulse={pulse}>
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
        </div>
      </Surface>
    </div>
  );
}
