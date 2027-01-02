import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { useMeterValueFormatter } from '../../../../../hooks/useMeterValueFormatter';
import { useLiveSessionBill } from '../../resourceBillingInfo/metering/useLiveSessionBill';
import { useResourceBilling } from '../../resourceBillingInfo/useResourceBilling';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

/** In the action card while the viewer's session runs: cost so far and one chip per meter. */
export function SessionCostSummary({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const format = useMeterValueFormatter();
  const billing = useResourceBilling(resourceId);
  const bill = useLiveSessionBill(resourceId, billing.currency ?? '', billing.minorUnit, billing.applies);

  if (!bill) return null;
  const showCost = billing.applies && !!billing.currency && bill.showsEstimate;
  if (!showCost && !bill.meters.length) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2" data-cy="session-cost-summary">
      <div className="flex flex-wrap gap-1.5">
        {bill.meters.map((meter) => (
          <Chip key={meter.id} variant="secondary">
            {meter.meterName}: {meter.latestValue == null ? '–' : format(meter.latestValue)}
          </Chip>
        ))}
      </div>
      {showCost && (
        <p className="ml-auto text-right text-sm">
          <span className="text-muted">{t('action.costSoFar')} </span>
          <span className="font-semibold tabular-nums">{bill.estimateText}</span>
        </p>
      )}
    </div>
  );
}
