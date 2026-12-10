import type { StartReadinessReason } from '../../../usage/hooks/useStartReadiness';
import type { SectionAttentionItem, SectionAction } from '../model/types';

interface MeteringFacts {
  /** Why a session cannot start. Only filled for viewers with `resources.update`. */
  reasons: StartReadinessReason[];
  status: Array<{ meterId: number; name: string; problems: string[]; allocation?: string }>;
  /** Sessions whose meter reading could not be settled into a bill yet. */
  unsettled?: Array<{ sessionId: number | string; meterName: string; status: string }>;
}

interface Wording {
  t: (key: string, params?: Record<string, string | number>) => string;
  /** The flows page, for viewers who may edit flows. Without it, the fix opens the Prices drawer and its notices. */
  flowsHref?: string;
}

/**
 * The Prices section's items: meter nodes in a switched-off flow, meters that cannot be split between sessions, and
 * unsettled meter charges. The metering status is readable with `billing.manage`, so a billing manager who may not
 * see the Meters section learns about them here.
 */
export function meteringStatusAttention(facts: MeteringFacts, { t, flowsHref }: Wording): SectionAttentionItem[] {
  const review: SectionAction = { label: t('meters.review'), section: 'prices' };
  const check: SectionAction = flowsHref ? { label: t('meters.check'), href: flowsHref } : review;
  // A meter whose start is refused already has a blocking item in the Meters section that names the cause.
  const blocked = new Set(facts.reasons.map((reason) => reason.meterId).filter((id) => id !== undefined));

  const warnings: SectionAttentionItem[] = facts.status.flatMap((meter) => {
    const items: SectionAttentionItem[] = [];
    if (meter.problems.includes('in-disabled-flow') && !blocked.has(meter.meterId)) {
      items.push({
        id: `disabled-${meter.meterId}`,
        severity: 'warning',
        title: t('meters.disabledTitle', { name: meter.name }),
        action: check,
      });
    }
    if (meter.allocation === 'shared' && meter.problems.includes('shared-needs-collect')) {
      items.push({
        id: `sharing-${meter.meterId}`,
        severity: 'warning',
        title: t('meters.sharingTitle', { name: meter.name }),
        action: check,
      });
    }
    return items;
  });

  // The settlement notices, with their retry and waive buttons, live in the Prices drawer.
  const unsettled: SectionAttentionItem[] = (facts.unsettled ?? []).map((session) => ({
    id: `unsettled-${session.sessionId}`,
    severity: session.status === 'pending' ? 'warning' : 'danger',
    title: t(session.status === 'pending' ? 'meters.settlementPendingTitle' : 'meters.settlementFailedTitle', {
      name: session.meterName,
    }),
    action: review,
  }));

  return [...unsettled, ...warnings];
}
