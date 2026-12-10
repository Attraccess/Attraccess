import type { SectionAttentionItem } from '../model/types';
import type { StartReadinessReason } from '../../../usage/hooks/useStartReadiness';

interface MeterFacts {
  /** Undefined while loading. */
  meters?: unknown[];
  /** Why a session cannot start. */
  reasons: StartReadinessReason[];
  status: Array<{ meterId: number; name: string; problems: string[]; allocation?: string }>;
  /** Sessions whose meter reading could not be settled into a bill yet. */
  unsettled?: Array<{ sessionId: number | string; meterName: string; status: string }>;
}

interface Wording {
  t: (key: string, params?: Record<string, string | number>) => string;
  flowsHref: string;
}

/** No meters, billed meters without a measuring flow (blocking), and the other metering setup problems. */
export function meterAttention(facts: MeterFacts, { t, flowsHref }: Wording): SectionAttentionItem[] {
  const fix = { label: t('meters.fix'), href: flowsHref };
  const check = { label: t('meters.check'), href: flowsHref };

  const blocking: SectionAttentionItem[] = facts.reasons.map((reason, index) => ({
    id: `blocked-${reason.meterId ?? reason.code}-${index}`,
    severity: 'danger',
    title:
      reason.code === 'METER_NOT_CONFIGURED'
        ? t('meters.unconfiguredTitle', { name: reason.meterName ?? '' })
        : t('meters.setupTitle'),
    detail:
      reason.code === 'METER_NOT_CONFIGURED'
        ? t('meters.unconfiguredDetail')
        : t('meters.setupDetail', { code: reason.code }),
    action: fix,
  }));

  const warnings: SectionAttentionItem[] = facts.status.flatMap((meter) => {
    const items: SectionAttentionItem[] = [];
    if (meter.problems.includes('in-disabled-flow')) {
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

  // The settlement notices live in the Prices drawer; billing managers learn about them from here.
  const unsettled: SectionAttentionItem[] = (facts.unsettled ?? []).map((session) => ({
    id: `unsettled-${session.sessionId}`,
    severity: session.status === 'pending' ? 'warning' : 'danger',
    title: t(session.status === 'pending' ? 'meters.settlementPendingTitle' : 'meters.settlementFailedTitle', {
      name: session.meterName,
    }),
    action: { label: t('meters.settlementReview'), section: 'prices' },
  }));

  const empty: SectionAttentionItem[] =
    facts.meters && facts.meters.length === 0
      ? [
          {
            id: 'none',
            severity: 'accent',
            title: t('meters.noneTitle'),
            detail: t('meters.noneDetail'),
            action: { label: t('meters.create'), section: 'meters' },
          },
        ]
      : [];

  return [...blocking, ...unsettled, ...warnings, ...empty];
}
