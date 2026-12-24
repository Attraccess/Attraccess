import type { BillingService } from '../../../../billing/charges/billing.service';
import type { ResourceMeteringService } from '../../../../resources/metering/resource-metering.service';
import { formatReaderMoney } from '../billing/reader-money';

/**
 * The meter readings of one session for the reader. Catalog entries include captured terms with unavailable values
 * for skipped free meters. A new session's meter reading is never attached to an earlier usage snapshot.
 */
export function sessionMeterReadings(
  meters: Awaited<ReturnType<ResourceMeteringService['getLive']>>['meters'],
  usageId: number,
  billingConfiguration: Awaited<ReturnType<BillingService['getConfiguration']>>,
) {
  return meters.flatMap((entry) => {
    const own = (entry.sessions ?? [entry.session]).find((session) => session?.usageId === usageId);
    return own
      ? [
          {
            id: entry.id,
            name: own.meterName,
            creditsPerUnit: own.creditsPerUnit,
            formattedRate: formatReaderMoney(own.creditsPerUnit, billingConfiguration),
            value: own.latestValue,
          },
        ]
      : [];
  });
}
