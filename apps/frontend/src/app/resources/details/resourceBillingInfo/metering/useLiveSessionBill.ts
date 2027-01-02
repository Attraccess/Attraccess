import { useEffect, useState } from 'react';
import { useGetResourceMeteringLive, useResourceUsageGetActiveSession } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  estimateLiveBill,
  hasBillableRates,
  hasBillingFactor,
  liveSessionMeters,
  unsplitLivePricing,
} from '@attraccess/shared';
import { useAuth } from '../../../../../hooks/useAuth';
import { useCreditsFormatter } from '../../../../../hooks/useCreditsFormatter';
import { useRunningPartBilling } from './useRunningPartBilling';
import de from './de.json';
import en from './en.json';

/** The viewer's running session and what it costs so far. Shared by the billing card and the action card. */
export function useLiveSessionBill(resourceId: number, currency: string, minorUnit: number, billed = true) {
  const { t } = useTranslations({ en, de });
  const formatMoney = useCreditsFormatter(minorUnit);

  const { data: active } = useResourceUsageGetActiveSession({ path: { resourceId } }, undefined);
  const { user } = useAuth();
  // With parallel sessions `usage` may be someone else's (when I have none), so only show my own then.
  // A redacted session (no user) only tells the viewer the resource is in use; its time and cost are not theirs to see.
  const usages = active?.usages;
  const usage =
    (active?.maxParallelSessions ?? 1) > 1
      ? (usages?.find((u) => u.userId === user?.id && u.user) ?? null)
      : active?.usage?.user
        ? active.usage
        : null;
  const { data: live } = useGetResourceMeteringLive({ path: { resourceId } }, undefined, {
    enabled: !!usage,
    refetchInterval: 10_000,
  });

  // Without billing there is no bill to estimate, and the billing API would only refuse the question.
  const part = useRunningPartBilling(billed ? usage : null);
  const { continuation } = part;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!usage) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [usage]);

  if (!usage) return null;

  const money = (credits: number) => t('live.billingValue', { credits: formatMoney(credits), currency });

  const elapsedMs = Math.max(0, now - new Date(usage.startTime).getTime());
  // With parallel sessions every running session has its own meter session.
  const parallel = (active?.maxParallelSessions ?? 1) > 1;
  const { meters, waiting: waitingForMeters } = liveSessionMeters({
    usage,
    live: live?.meters,
    parallel,
    otherRunningIds: (usages ?? []).filter((u) => u.id !== usage.id).map((u) => u.id),
  });
  const pricing = continuation ? part.data : unsplitLivePricing(usage);
  const estimate =
    waitingForMeters || !pricing ? null : (estimateLiveBill({ usage, pricing, elapsedMs, meters })?.amount ?? null);
  const estimateText = () => {
    if (waitingForMeters) return t('live.estimateWaiting');
    if (!pricing) return t(part.isError ? 'live.estimatePartUnavailable' : 'live.estimateLoading');
    return estimate == null ? t('live.estimateUnavailable') : money(estimate);
  };
  // Without the session's billing factor (someone else's session) the viewer gets no estimate of it.
  const showsEstimate = hasBillableRates(usage, meters) && part.canEstimate && hasBillingFactor(usage);

  return { usage, continuation, elapsedMs, meters, money, showsEstimate, estimateText: estimateText() };
}
