import type { UsageSession } from '@attraccess/application-models';
import {
  estimateLiveBill,
  hasBillableRates,
  liveSessionMeters,
  unsplitLivePricing,
  type LiveBillMeter,
  type LiveBillMeterSession,
} from '@attraccess/shared';
import { Injectable, Logger } from '@nestjs/common';
import { BillingService } from '../../../../billing/charges/billing.service';
import { sessionLimitOf } from '../../../../resources/usage/sessions/active-usage';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { formatReaderMoney, formatReaderQuantity, readerRowName, type ReaderCurrency } from './reader-money';
import { ReaderPricesService } from './reader-prices.service';

export type ReaderCostRow =
  | { kind: 'use'; amount: string }
  | { kind: 'minutes'; minutes: number; rate: string; amount: string }
  | { kind: 'meter'; name: string; quantity: string; rate: string; amount: string; shared?: true }
  | { kind: 'factor'; factor: number; amount: string };

/** What the signed-in person's running session costs so far. Every amount is calculated and formatted here. */
export interface ReaderSessionCost {
  /**
   * `waiting`: a priced meter has no reading yet. `afterUse`: only parts cost money that are known at the end.
   * `unavailable`: it cannot be calculated. Only `amount` comes with a total and rows.
   */
  state: 'amount' | 'waiting' | 'afterUse' | 'unavailable';
  total?: string;
  rows?: ReaderCostRow[];
  /** Meter rows that did not fit into the message; their amounts are in the total. */
  omitted?: number;
  /** What the estimate leaves out: the operating time, and extra items by name. */
  missing?: { operating?: true; items?: string[]; moreItems?: number };
  /** The own share of a shared meter still changes with its next reading; the name, when it is one meter. */
  provisional?: true;
  provisionalMeter?: string;
  /** The project was changed: only the part since then is estimated, the earlier ones are charged already. */
  split?: true;
}

/** A meter session as `ResourceMeteringService.getLive` answers it. */
interface LiveMeterSession extends LiveBillMeterSession {
  meterName: string;
  latestValue: string | null;
  shared?: boolean;
  provisional?: boolean;
}

/** With the name limits these keep the whole usage stats answer below the reader's 4096 byte buffer. */
export const MAX_READER_COST_METERS = 10;
const MAX_MISSING_ITEMS = 5;

@Injectable()
export class ReaderCostService {
  private readonly logger = new Logger(ReaderCostService.name);

  constructor(
    private readonly billing: BillingService,
    private readonly usages: ResourceUsageService,
    private readonly prices: ReaderPricesService,
  ) {}

  /** Undefined when the session costs nothing. A failure is an answer: the reader must not keep an old amount. */
  async costOf(
    usage: UsageSession,
    live: readonly LiveBillMeter<LiveMeterSession>[],
    currency: ReaderCurrency,
    now = new Date(),
  ): Promise<ReaderSessionCost | undefined> {
    try {
      return await this.calculate(usage, live, currency, now);
    } catch (error) {
      this.logger.warn(`Could not estimate the cost of usage ${usage.id}: ${(error as Error).message}`);
      return { state: 'unavailable' };
    }
  }

  private async calculate(
    usage: UsageSession,
    live: readonly LiveBillMeter<LiveMeterSession>[],
    currency: ReaderCurrency,
    now: Date,
  ): Promise<ReaderSessionCost | undefined> {
    const items = (await this.prices.additionalItems([usage.resourceId])).get(usage.resourceId) ?? [];
    const operating = (usage.operatingDurationCreditsPerMinute ?? 0) > 0;
    const names = items.slice(0, MAX_MISSING_ITEMS).map((item) => readerRowName(item.name, 24));
    const more = items.length - names.length;
    const missing =
      operating || items.length > 0
        ? {
            missing: {
              ...(operating ? { operating: true as const } : {}),
              ...(names.length > 0 ? { items: names } : {}),
              ...(more > 0 ? { moreItems: more } : {}),
            },
          }
        : {};
    const split = usage.projectSwitchCharging == null ? {} : { split: true as const };

    const running = await this.usages.getActiveSessionsForResource(usage.resourceId);
    const { meters, waiting } = liveSessionMeters({
      usage,
      live,
      parallel: sessionLimitOf(usage.resource ?? running.find(({ id }) => id === usage.id)?.resource) > 1,
      otherRunningIds: running.filter(({ id }) => id !== usage.id).map(({ id }) => id),
    });
    if (!hasBillableRates(usage, meters)) {
      return 'missing' in missing ? { state: 'afterUse', ...missing, ...split } : undefined;
    }
    if (waiting) return { state: 'waiting', ...missing, ...split };

    const pricing = split.split ? await this.billing.getRunningPartBilling(usage.id) : unsplitLivePricing(usage);
    const elapsedMs = Math.max(0, now.getTime() - usage.startTime.getTime());
    const estimate = pricing && estimateLiveBill({ usage, pricing, elapsedMs, meters });
    if (!estimate) return { state: 'unavailable', ...missing, ...split };

    const money = (credits: number) => formatReaderMoney(credits, currency);
    const paid = meters.filter((meter) => meter.creditsPerUnit > 0);
    const shown = paid.slice(0, MAX_READER_COST_METERS);
    const factor = usage.billingFactor ?? 100;
    const rate = usage.sessionDurationCreditsPerMinute ?? 0;
    const provisional = paid.filter((meter) => meter.shared && meter.provisional);
    return {
      state: 'amount',
      total: money(estimate.amount),
      rows: [
        ...(estimate.flatCredits > 0 ? [{ kind: 'use' as const, amount: money(estimate.flatCredits) }] : []),
        ...(rate > 0
          ? [
              {
                kind: 'minutes' as const,
                minutes: estimate.minutes,
                rate: money(rate),
                amount: money(estimate.minuteCredits),
              },
            ]
          : []),
        ...shown.map((meter) => ({
          kind: 'meter' as const,
          name: readerRowName(meter.meterName, 24),
          quantity: formatReaderQuantity(meter.latestValue ?? '0'),
          rate: money(meter.creditsPerUnit),
          amount: money(meter.chargeCredits ?? 0),
          ...(meter.shared ? { shared: true as const } : {}),
        })),
        ...(factor === 100 ? [] : [{ kind: 'factor' as const, factor, amount: money(-estimate.discount) }]),
      ],
      ...(paid.length > shown.length ? { omitted: paid.length - shown.length } : {}),
      ...missing,
      ...(provisional.length > 0 ? { provisional: true as const } : {}),
      ...(provisional.length === 1 ? { provisionalMeter: readerRowName(provisional[0].meterName, 24) } : {}),
      ...split,
    };
  }
}
