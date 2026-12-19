import { useMemo } from 'react';
import {
  useGetBillingConfiguration,
  useGetOneResourceById,
  useGetResourceBillingConfiguration,
  useListResourceMeters,
} from '@attraccess/react-query-client';
import { useModuleLicense } from '../../../../components/licenseRefusal/useModuleLicense';
import { dbCurrencyToUserCurrency } from '@attraccess/shared';

export interface BillingItem {
  name: string;
  unitPrice: number;
  quantity: number;
}

export interface BillingMeter {
  id: number;
  name: string;
  creditsPerUnit: number;
  session?: unknown;
}

export interface ResourceBilling {
  /** The license has billing and the resource is a machine with a price configuration. */
  applies: boolean;
  currency?: string;
  minorUnit: number;
  /** In the user currency, not minor units. */
  perUse: number;
  perMinute: number;
  perOperatingMinute: number;
  /** Raw minor units, for exact calculations. */
  rawPrices: { perUse: number; perMinute: number; perOperatingMinute: number };
  /** Raw minor units. */
  additionalItems: BillingItem[];
  /** Raw minor units, like the meter list. */
  meters: BillingMeter[];
  isFree: boolean;
  hasMeterSessions: boolean;
}

/** A resource's prices. Shared by the price card, the page header and the section summaries. */
export function useResourceBilling(resourceId: number): ResourceBilling {
  const { status: licenseStatus } = useModuleLicense('billing');
  // The billing API needs its license module: without it, nothing is asked that would only be refused.
  const hasBilling = licenseStatus === 'licensed';
  const { data: configuration } = useGetBillingConfiguration(undefined, undefined, { enabled: hasBilling });
  const { data: resourceConfiguration } = useGetResourceBillingConfiguration({ path: { resourceId } }, undefined, {
    enabled: hasBilling,
  });
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: meters = [] } = useListResourceMeters({ path: { resourceId } }, undefined, {
    refetchInterval: 10_000,
  });

  return useMemo(() => {
    const prices = resourceConfiguration?.configuration as
      { creditsPerUsage?: number; creditsPerMinute?: number; creditsPerOperatingMinute?: number } | undefined;
    const rawPrices = {
      perUse: prices?.creditsPerUsage ?? 0,
      perMinute: prices?.creditsPerMinute ?? 0,
      perOperatingMinute: prices?.creditsPerOperatingMinute ?? 0,
    };
    const money = (value: number) => (configuration ? dbCurrencyToUserCurrency(value, configuration.minorUnit) : 0);
    const perUse = money(rawPrices.perUse);
    const perMinute = money(rawPrices.perMinute);
    const perOperatingMinute = money(rawPrices.perOperatingMinute);
    const additionalItems = resourceConfiguration?.additionalItems ?? [];
    const hasMeterRates = meters.some((meter) => meter.creditsPerUnit > 0);

    return {
      applies: hasBilling && !!resourceConfiguration && resource?.type === 'machine',
      currency: configuration?.currency,
      minorUnit: configuration?.minorUnit ?? 2,
      perUse,
      perMinute,
      perOperatingMinute,
      rawPrices,
      additionalItems,
      meters,
      isFree: !perUse && !perMinute && !perOperatingMinute && !hasMeterRates && additionalItems.length === 0,
      hasMeterSessions: meters.some((meter) => meter.session != null),
    };
  }, [configuration, resourceConfiguration, resource, hasBilling, meters]);
}
