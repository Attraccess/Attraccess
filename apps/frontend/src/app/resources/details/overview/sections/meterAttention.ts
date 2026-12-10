import type { SectionAttentionItem } from '../model/types';
import type { StartReadinessReason } from '../../../usage/hooks/useStartReadiness';

interface MeterFacts {
  /** Undefined while loading. */
  meters?: unknown[];
  /** Why a session cannot start. */
  reasons: StartReadinessReason[];
}

interface Wording {
  t: (key: string, params?: Record<string, string | number>) => string;
  flowsHref: string;
}

function blockingDetail(reason: StartReadinessReason, t: Wording['t']): string {
  if (reason.code !== 'METER_NOT_CONFIGURED') return t('meters.setupDetail', { code: reason.code });
  // The meter is defined, but only in a flow that is switched off.
  if (reason.problems?.includes('start-switched-off')) return t('meters.switchedOffDetail');
  return t('meters.unconfiguredDetail');
}

/**
 * The Meters section's items: every reason that refuses a session start (blocking), and no meters at all. The other
 * metering problems are the Prices section's (see `meteringStatusAttention`), so billing managers see them too.
 */
export function meterAttention(facts: MeterFacts, { t, flowsHref }: Wording): SectionAttentionItem[] {
  const blocking: SectionAttentionItem[] = facts.reasons.map((reason, index) => ({
    id: `blocked-${reason.meterId ?? reason.code}-${index}`,
    severity: 'danger',
    blocking: true,
    title:
      reason.code === 'METER_NOT_CONFIGURED'
        ? t('meters.unconfiguredTitle', { name: reason.meterName ?? '' })
        : t('meters.setupTitle'),
    detail: blockingDetail(reason, t),
    action: { label: t('meters.fix'), href: flowsHref },
  }));

  const empty: SectionAttentionItem[] =
    facts.meters && facts.meters.length === 0
      ? [
          {
            id: 'none',
            severity: 'accent',
            title: t('meters.noneTitle'),
            detail: t('meters.noneDetail'),
            action: { label: t('meters.open'), section: 'meters' },
          },
        ]
      : [];

  return [...blocking, ...empty];
}
