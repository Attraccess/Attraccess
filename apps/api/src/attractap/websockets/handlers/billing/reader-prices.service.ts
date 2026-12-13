import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import { Injectable } from '@nestjs/common';
import { additionalItemOf } from '../../../../billing/additional-item';
import { BillingService } from '../../../../billing/charges/billing.service';
import { ResourceFlowsService } from '../../../../resources/flows/resource-flows.service';
import { MeterPrices } from '../../../../resources/metering/meter-prices';
import { formatReaderMoney, readerRowName, type ReaderCurrency } from './reader-money';

/** An extra item a flow adds to the bill. Its quantity can still change when the flow runs. */
export interface AdditionalItem {
  name: string;
  credits: number;
}

/** What a machine costs, in minor units. */
export interface MachinePrices {
  perUsage: number;
  perMinute: number;
  perOperatingMinute: number;
  /** The meters that cost something. */
  meters: { name: string; creditsPerUnit: number }[];
  items: AdditionalItem[];
}

/**
 * The short price of a resource in the signed-in person's resource list: formatted amounts, and whether meters or
 * extra items come on top. The reader fits as many parts as it has room for and says so when parts are left out.
 */
export interface ReaderListPrice {
  use?: string;
  min?: string;
  op?: string;
  meter?: true;
  items?: true;
  /** The person's billing factor in percent, when it is not 100. */
  factor?: number;
}

export interface ReaderPriceRow {
  kind: 'use' | 'minute' | 'operatingMinute' | 'meter' | 'item';
  name?: string;
  amount: string;
}

/** The reader's whole price table. `omitted` counts the rows that did not fit into one message. */
export interface ReaderPriceTable {
  rows: ReaderPriceRow[];
  factor?: number;
  omitted?: number;
}

/** Together with the name limit this keeps a price table below 4096 bytes, what the reader reads at once. */
export const MAX_READER_PRICE_ROWS = 20;

const billingFactor = (factor: number | null | undefined) => (factor == null || factor === 100 ? {} : { factor });

/** Prices as the reader shows them, from the same configuration the web app reads. */
@Injectable()
export class ReaderPricesService {
  constructor(
    private readonly billing: BillingService,
    private readonly meterPrices: MeterPrices,
    private readonly flows: ResourceFlowsService,
  ) {}

  currency(): Promise<ReaderCurrency> {
    return this.billing.getConfiguration();
  }

  /** The machines of the list that cost something. Doors are never billed. */
  async pricesOf(resources: readonly { id: number; type: ResourceType }[]): Promise<Map<number, MachinePrices>> {
    const ids = resources.filter((resource) => resource.type === ResourceType.Machine).map(({ id }) => id);
    const items = await this.additionalItems(ids);
    const prices = await Promise.all(ids.map((id) => this.loadPrices(id, items.get(id) ?? [])));
    return new Map(ids.flatMap((id, index) => (costsSomething(prices[index]) ? [[id, prices[index]] as const] : [])));
  }

  async pricesOfMachine(resourceId: number): Promise<MachinePrices> {
    const items = await this.additionalItems([resourceId]);
    return this.loadPrices(resourceId, items.get(resourceId) ?? []);
  }

  private async loadPrices(resourceId: number, items: AdditionalItem[]): Promise<MachinePrices> {
    const [configuration, meters] = await Promise.all([
      this.billing.getResourceBillingConfiguration(resourceId),
      this.meterPrices.list(resourceId),
    ]);
    return {
      perUsage: configuration.creditsPerUsage,
      perMinute: configuration.creditsPerMinute,
      perOperatingMinute: configuration.creditsPerOperatingMinute,
      meters: meters.filter((meter) => meter.creditsPerUnit > 0),
      items,
    };
  }

  async additionalItems(resourceIds: number[]): Promise<Map<number, AdditionalItem[]>> {
    const nodes = await this.flows.getNodesForResources(
      resourceIds,
      ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
    );
    return new Map(
      [...nodes].map(([resourceId, items]) => [
        resourceId,
        items.map((node) => {
          const { name, unitPrice, quantity } = additionalItemOf(node);
          return { name, credits: unitPrice * quantity };
        }),
      ]),
    );
  }
}

function costsSomething(prices: MachinePrices): boolean {
  return (
    prices.perUsage > 0 ||
    prices.perMinute > 0 ||
    prices.perOperatingMinute > 0 ||
    prices.meters.length > 0 ||
    prices.items.length > 0
  );
}

export function readerListPrice(
  prices: MachinePrices,
  currency: ReaderCurrency,
  factor: number | null | undefined,
): ReaderListPrice {
  return {
    ...(prices.perUsage > 0 ? { use: formatReaderMoney(prices.perUsage, currency) } : {}),
    ...(prices.perMinute > 0 ? { min: formatReaderMoney(prices.perMinute, currency) } : {}),
    ...(prices.perOperatingMinute > 0 ? { op: formatReaderMoney(prices.perOperatingMinute, currency) } : {}),
    ...(prices.meters.length > 0 ? { meter: true } : {}),
    ...(prices.items.length > 0 ? { items: true } : {}),
    ...billingFactor(factor),
  };
}

export function readerPriceTable(
  prices: MachinePrices,
  currency: ReaderCurrency,
  factor: number | null | undefined,
): ReaderPriceTable {
  const money = (credits: number) => formatReaderMoney(credits, currency);
  const rows: ReaderPriceRow[] = [
    ...(prices.perUsage > 0 ? [{ kind: 'use' as const, amount: money(prices.perUsage) }] : []),
    ...(prices.perMinute > 0 ? [{ kind: 'minute' as const, amount: money(prices.perMinute) }] : []),
    ...(prices.perOperatingMinute > 0
      ? [{ kind: 'operatingMinute' as const, amount: money(prices.perOperatingMinute) }]
      : []),
    ...prices.meters.map((meter) => ({
      kind: 'meter' as const,
      name: readerRowName(meter.name),
      amount: money(meter.creditsPerUnit),
    })),
    ...prices.items.map((item) => ({
      kind: 'item' as const,
      name: readerRowName(item.name),
      amount: money(item.credits),
    })),
  ];
  const omitted = rows.length - MAX_READER_PRICE_ROWS;
  return {
    rows: rows.slice(0, MAX_READER_PRICE_ROWS),
    ...billingFactor(factor),
    ...(omitted > 0 ? { omitted } : {}),
  };
}
