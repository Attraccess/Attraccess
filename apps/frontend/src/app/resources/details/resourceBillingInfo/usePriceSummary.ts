import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useCreditsFormatter } from '../../../../hooks/useCreditsFormatter';
import { useResourceBilling } from './useResourceBilling';
import de from './de.json';
import en from './en.json';

export interface PriceSummary {
  /** Per use and per minute, e.g. "1 € + 0.25 €/min". */
  short: string;
  /** Meter prices, e.g. "+ 0.35 €/kWh". */
  meters?: string;
}

/** The price in one line, or undefined when billing does not apply or the resource is free. */
export function usePriceSummary(resourceId: number): PriceSummary | undefined {
  const { t } = useTranslations({ en, de });
  const billing = useResourceBilling(resourceId);
  const formatNumber = useNumberFormatter();
  const formatCredits = useCreditsFormatter(billing.minorUnit);
  const { applies, currency } = billing;
  if (!applies || !currency || billing.isFree) return undefined;

  const value = (amount: number) => t('billingValue', { credits: formatNumber(amount), currency });
  const parts = [
    billing.perUse ? value(billing.perUse) : null,
    billing.perMinute ? t('short.perMinute', { price: value(billing.perMinute) }) : null,
    billing.perOperatingMinute ? t('short.perOperatingMinute', { price: value(billing.perOperatingMinute) }) : null,
  ].filter(Boolean);
  const meters = billing.meters
    .filter((meter) => meter.creditsPerUnit > 0)
    .map((meter) =>
      t('short.meter', {
        price: t('billingValue', { credits: formatCredits(meter.creditsPerUnit), currency }),
        name: meter.name,
      }),
    );

  return {
    short: parts.join(' + ') || t('short.metered'),
    meters: meters.length ? `+ ${meters.join(' + ')}` : undefined,
  };
}
