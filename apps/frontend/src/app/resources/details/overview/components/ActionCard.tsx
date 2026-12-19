import { CSSProperties, useEffect, useState } from 'react';
import { cn, Surface } from '@heroui/react';
import { pulseAttribute, useChangePulse, useMotionLevel, useTranslations } from '@attraccess/plugins-frontend-ui';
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
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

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
  const { t } = useTranslations({ en, de });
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
  // A callback ref: the frame only mounts once the resource has loaded, after the first render.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useHeightEaseOnChange(frame, kind, level !== 'off');
  useKeepFocusInCard(frame, kind);
  // The border colour only crossfades once the first status has been drawn: the status arriving after loading is not
  // a change.
  const [hasDrawnStatus, setHasDrawnStatus] = useState(false);
  useEffect(() => {
    if (kind !== undefined) setHasDrawnStatus(true);
  }, [kind]);

  if (!resource) return null;

  return (
    // Takes focus when the control that had it disappears with a status change (useKeepFocusInCard), so it is named
    // after the status and shows the focus ring for keyboard users.
    <div
      ref={setFrame}
      tabIndex={-1}
      role="group"
      aria-label={kind ? t(`status.${kind}`) : resource.name}
      className="rounded-xl outline-none focus-visible:focus-ring"
      data-cy="resource-action-card-frame"
    >
      {/* No surface fill: the form fields inside would be invisible on one (ATT-834). */}
      <Surface
        variant="transparent"
        className={cn(
          'motion-wash relative flex flex-col gap-3 rounded-xl border border-l-4 border-separator p-3 sm:p-4',
          hasDrawnStatus && 'motion-border',
          kind && ACCENT[kind],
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
            // The suggested top-up stays at the plain prices (factor 100), as before ATT-1525.
            insufficientBalanceDesiredAmount={Math.ceil(exampleCost(billing, 10, 10, 100) ?? 0) || 10}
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
