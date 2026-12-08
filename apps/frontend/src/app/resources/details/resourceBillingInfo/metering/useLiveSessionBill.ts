import { useEffect, useState } from 'react';
import { useGetResourceMeteringLive, useResourceUsageGetActiveSession } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../../../hooks/useAuth';
import { useCreditsFormatter } from '../../../../../hooks/useCreditsFormatter';
import { estimateLiveBill, hasBillableRates, hasBillingFactor } from './estimateLiveBill';
import { useRunningPartBilling } from './useRunningPartBilling';
import de from './de.json';
import en from './en.json';

/** The viewer's running session and what it costs so far. Shared by the billing card and the action card. */
export function useLiveSessionBill(resourceId: number, currency: string, minorUnit: number) {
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

  const part = useRunningPartBilling(usage);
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
  // With parallel sessions every running session has its own meter session. One that belongs to another running
  // session is expected in the list, not stale data to wait for.
  const parallel = (active?.maxParallelSessions ?? 1) > 1;
  const otherRunningIds = new Set(parallel ? (usages ?? []).filter((u) => u.id !== usage.id).map((u) => u.id) : []);
  const heldElsewhere = (session: { usageId: number } | null | undefined) =>
    !!session && otherRunningIds.has(session.usageId);
  // A machine's sessions can share a meter: the viewer's own entry is looked up by usage, `session` is only the earliest.
  const ownSession = (meter: NonNullable<typeof live>['meters'][number]) =>
    meter.sessions?.find((session) => session.usageId === usage.id) ??
    (meter.session?.usageId === usage.id ? meter.session : undefined);
  const mismatchedUsage = live?.meters.some(
    (meter) =>
      meter.session && meter.session.usageId !== usage.id && !heldElsewhere(meter.session) && !ownSession(meter),
  );
  const meters =
    live?.meters.flatMap((meter) => {
      const own = ownSession(meter);
      return own ? [{ id: meter.id, ...own }] : [];
    }) ?? [];
  // Without a meter session of its own (parallel sessions) nothing is metered for this session, so nothing is awaited.
  const awaitsCharge = (meter: (typeof meters)[number]) =>
    meter.chargeCredits == null && !(parallel && meter.sessionId === null);
  const paidRates =
    usage.meterRates?.filter((rate) => typeof rate.creditsPerUnit === 'number' && rate.creditsPerUnit > 0) ?? [];
  const waitingForMeters =
    !live ||
    mismatchedUsage ||
    meters.some((meter) => meter.creditsPerUnit > 0 && awaitsCharge(meter)) ||
    paidRates.some(
      (rate) =>
        !live.meters.some((meter) => meter.id === rate.meterId && heldElsewhere(meter.session)) &&
        !meters.some((meter) => meter.id === rate.meterId && !awaitsCharge(meter)),
    );
  const pricing = continuation
    ? part.data
    : { flatCredits: usage.creditsPerUsage ?? 0, roundingStartTime: usage.startTime, priorCredits: 0 };
  const estimate = waitingForMeters || !pricing ? null : estimateLiveBill({ usage, pricing, elapsedMs, meters });
  const estimateText = () => {
    if (waitingForMeters) return t('live.estimateWaiting');
    if (!pricing) return t(part.isError ? 'live.estimatePartUnavailable' : 'live.estimateLoading');
    return estimate == null ? t('live.estimateUnavailable') : money(estimate);
  };
  // Without the session's billing factor (someone else's session) the viewer gets no estimate of it.
  const showsEstimate = hasBillableRates(usage, paidRates, meters) && part.canEstimate && hasBillingFactor(usage);

  return { usage, continuation, elapsedMs, meters, money, showsEstimate, estimateText: estimateText() };
}
