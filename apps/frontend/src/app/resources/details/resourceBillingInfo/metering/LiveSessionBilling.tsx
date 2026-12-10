import { useMeterValueFormatter } from '../../../../../hooks/useMeterValueFormatter';
import { Fragment } from 'react';
import { Activity } from 'lucide-react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatDurationMs } from '@attraccess/shared';
import { AllocationBreakdown, useAllocationShareLine } from '../../../../../components/allocationBreakdown';
import { useLiveSessionBill } from './useLiveSessionBill';
import de from './de.json';
import en from './en.json';

interface Props {
  resourceId: number;
  currency: string;
  minorUnit: number;
  dlClass: string;
  valueClass: string;
}

/** Running session: meter value, meter cost so far, and an estimate of the whole bill. */
export function LiveSessionBilling({ resourceId, currency, minorUnit, dlClass, valueClass }: Props) {
  const { t } = useTranslations({ en, de });
  const formatValue = useMeterValueFormatter();
  const shareLine = useAllocationShareLine();
  const bill = useLiveSessionBill(resourceId, currency, minorUnit);

  if (!bill) return null;
  const { continuation, elapsedMs, meters, money, showsEstimate, estimateText } = bill;

  return (
    <div className="flex flex-col gap-2" data-cy="live-session-billing">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Activity className="size-4" />
        {t('live.title')}
      </div>
      <dl className={dlClass}>
        <dt>{t(continuation ? 'live.partTime' : 'live.sessionTime')}</dt>
        <dd className={valueClass}>{formatDurationMs(elapsedMs)}</dd>
        {meters.map((meter) => (
          <Fragment key={meter.id}>
            <dt>{meter.meterName}</dt>
            <dd className={valueClass} data-cy="live-meter-value">
              {meter.latestValue == null
                ? meter.sessionId === null
                  ? t('live.meterUnavailable')
                  : t('live.meterWaiting')
                : meter.shared
                  ? meter.segments?.length
                    ? shareLine({
                        allocation: { kind: 'meter', segments: meter.segments },
                        shareValue: meter.latestValue,
                        formatMeterValue: formatValue,
                        soFar: true,
                      })
                    : t('live.meterShare', { value: formatValue(meter.latestValue) })
                  : formatValue(meter.latestValue)}
              {meter.shared && meter.provisional && meter.latestValue != null && (
                <small className="ml-1 text-foreground-500" data-cy="live-meter-provisional">
                  {t('live.provisional')}
                </small>
              )}
            </dd>
            <dt>{t('live.meterRate', { name: meter.meterName })}</dt>
            <dd className={valueClass} data-cy="live-meter-rate">
              {t('live.rateValue', { rate: money(meter.creditsPerUnit) })}
            </dd>
            {(meter.creditsPerUnit ?? 0) > 0 && (
              <>
                <dt>{t(meter.shared ? 'live.meterShareCost' : 'live.meterCost', { name: meter.meterName })}</dt>
                <dd className={valueClass}>{meter.chargeCredits == null ? '-' : money(meter.chargeCredits)}</dd>
              </>
            )}
          </Fragment>
        ))}
        {showsEstimate && (
          <>
            <dt>{t(continuation ? 'live.partEstimate' : 'live.estimate')}</dt>
            <dd className={`${valueClass} font-semibold`} data-cy="live-bill-estimate">
              {estimateText}
            </dd>
          </>
        )}
      </dl>
      <AllocationBreakdown
        entries={meters.flatMap((meter) =>
          meter.shared && meter.segments?.length
            ? [
                {
                  id: meter.id,
                  name: meter.meterName,
                  allocation: { kind: 'meter' as const, segments: meter.segments },
                  provisional: meter.provisional,
                },
              ]
            : [],
        )}
        formatMeterValue={formatValue}
        formatCredits={(credits) => money(Number(credits))}
      />
      {showsEstimate && (
        <small className="text-foreground-500">{t(continuation ? 'live.partEstimateNote' : 'live.estimateNote')}</small>
      )}
    </div>
  );
}
