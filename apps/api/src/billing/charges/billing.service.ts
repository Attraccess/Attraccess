import {
  BillingTransactionItemCreateSchema,
  BillingTransactionDetail,
  BillingTransactionPage,
  BillingTransactionRecord,
  BillingTransactionStatus,
  ProjectSwitchCharging,
  ResourceBillingConfigurationRecord,
  ResourceFlowNodeType,
  RunningPartBilling,
  SwitchedSessionCharge,
} from '@attraccess/application-models';
import { applyPartBillingFactor, toExactCredits } from '@attraccess/shared';
import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { billingTransactionAuditEvent } from '../../audit/policies/billing';
import { AUDIT_RECORDER, AuditRecorder } from '../../audit/recorder/audit-event';
import { UNIT_OF_WORK, type UnitOfWork } from '../../database/unit-of-work';
import { EmailService } from '../../email/email.service';
import { MetricsService } from '../../metrics/metrics.service';
import { ResourceFlowsService } from '../../resources/flows/resource-flows.service';
import { OperatingShare, operatingBreakdown } from '../../resources/operating-intervals/operating-share';
import { PaginationOptions } from '../../types/request';
import type { BillingTransactionSortField, ListSort } from '@attraccess/application-models';
import { BillingLedger } from '../accounting/billing-ledger';
import { BillingConfigurationDto } from '../dto/configuration.dto';
import { RefundTransactionDto } from '../dto/refund-transaction.dto';
import { SetBillingConfigurationDto } from '../dto/set-configuration.dto';
import { UpdateResourceBillingConfigurationDto } from '../dto/update-resource-billing-configuration.dto';
import { InsufficientBalanceError } from '../errors/insufficient-balance.error';
import { LiveNotificationsService } from '../live-notifications/live-notifications.service';
import { bestEffortPush } from '../live-notifications/best-effort-push';
import { BILLING_CONFIGURATION_STORE, BillingConfigurationStore } from '../ports/billing-configuration.port';
import {
  BILLING_LEDGER_STORE,
  BillingLedgerStore,
  BillingTransactionContext,
  ContinuedUsagePart,
  NewBillingTransactionItem,
} from '../ports/billing-ledger.port';
import { BillablePriceSnapshot, BillableUsage } from './billable-usage';
import {
  roundsWithPreviousParts,
  runningPartBilling,
  usagePartCharges,
  type UsagePartRates,
} from './project-switch-charges';

/** The price a flow's billing item node adds, as the node's schema reads it. */
const BILLING_ITEM_PRICE = BillingTransactionItemCreateSchema.pick({ unitPrice: true });

@Injectable()
export class BillingService {
  private readonly ledger: BillingLedger;

  constructor(
    @Inject(BILLING_LEDGER_STORE) private readonly ledgerStore: BillingLedgerStore,
    @Inject(BILLING_CONFIGURATION_STORE) private readonly configurationStore: BillingConfigurationStore,
    private readonly liveNotificationsService: LiveNotificationsService,
    private readonly resourceFlowsService: ResourceFlowsService,
    private readonly emailService: EmailService,
    @Inject(EventEmitter2)
    private readonly eventEmitter: EventEmitter2,
    private readonly metricsService: MetricsService,
    @Inject(AUDIT_RECORDER) private readonly auditService: AuditRecorder,
    @Inject(UNIT_OF_WORK) private readonly unitOfWork: UnitOfWork,
  ) {
    this.ledger = new BillingLedger(
      this.ledgerStore,
      this.configurationStore,
      this.liveNotificationsService,
      this.auditService,
      this.metricsService,
      this.eventEmitter,
    );
  }

  private readonly logger = new Logger(BillingService.name);

  /** Validate a tentative start without creating an externally visible billing transaction. */
  public async validateResourceUsageStart(
    resourceId: number,
    usage: BillablePriceSnapshot,
    user: { id: number },
    context?: BillingTransactionContext,
  ) {
    const resourceBillingConfiguration = await this.getResourceBillingConfiguration(resourceId, context);

    if (await this.isBillingEnabled(resourceId, context, usage)) {
      const balance = await this.getBalance(user.id, context);
      const sessionDurationRate =
        usage.sessionDurationCreditsPerMinute ?? resourceBillingConfiguration.creditsPerMinute;
      const creditsPerUsage = usage.creditsPerUsage ?? resourceBillingConfiguration.creditsPerUsage;
      if (balance < creditsPerUsage + sessionDurationRate) {
        throw new InsufficientBalanceError();
      }
    }
  }

  public async handleResourceUsageStart(
    resourceId: number,
    usage: BillablePriceSnapshot & { id: number },
    user: { id: number },
    context?: BillingTransactionContext,
  ) {
    await this.validateResourceUsageStart(resourceId, usage, user, context);
    await this.openUsageBill(usage.id, user.id, context);
  }

  /**
   * Whether the usage has a bill. Every running usage that started with billing has its pending one, so a running usage
   * without a bill started while billing was missing.
   */
  public async hasUsageBill(usageId: number, context: BillingTransactionContext): Promise<boolean> {
    return (await this.ledgerStore.findUsageTransaction(usageId, context)) !== null;
  }

  /** Removes the pending bill of a usage that ends without being charged because billing is missing. */
  public async discardUsageBill(usageId: number, context: BillingTransactionContext): Promise<void> {
    await this.ledgerStore.discardPendingUsageBill(usageId, context);
  }

  /**
   * Whether a flow can lower what a running usage of the resource costs, with a billing item priced below zero: the
   * resource's own flow, or a global flow that a project switch runs.
   */
  public async flowsMayLowerCharge(resourceId: number, context?: BillingTransactionContext): Promise<boolean> {
    const type = ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS;
    const own = await this.resourceFlowsService.getNodes(resourceId, type, context);
    const global = await this.resourceFlowsService.getGlobalNodesOfFlowsWith(
      ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED,
      type,
      context,
    );
    return [...own, ...global].some((node) => {
      const item = BILLING_ITEM_PRICE.safeParse(node.data);
      return item.success && item.data.unitPrice < 0;
    });
  }

  /**
   * The pending bill of the usage that continues a session after a project switch. Only a resource that charges the
   * continuation like a new session checks the balance again.
   */
  public async handleResourceUsageContinuation(
    resourceId: number,
    usage: BillablePriceSnapshot & { id: number; projectSwitchCharging?: ProjectSwitchCharging | null },
    user: { id: number },
    context: BillingTransactionContext,
  ) {
    if (usage.projectSwitchCharging === ProjectSwitchCharging.NEW_SESSION)
      await this.validateResourceUsageStart(resourceId, usage, user, context);
    await this.openUsageBill(usage.id, user.id, context);
  }

  private async openUsageBill(usageId: number, userId: number, context?: BillingTransactionContext) {
    await this.ledgerStore.insertTransaction(
      {
        userId,
        resourceUsageId: usageId,
        amount: 0,
        status: BillingTransactionStatus.Pending,
      },
      {
        context,
        audit: (transactionId) =>
          billingTransactionAuditEvent({
            transactionId,
            userId,
            amount: 0,
            status: BillingTransactionStatus.Pending,
            source: 'resource-usage',
          }),
      },
    );
  }

  public async isBillingEnabled(
    resourceId: number,
    context?: BillingTransactionContext,
    usage?: BillablePriceSnapshot,
  ) {
    const configuration = await this.getResourceBillingConfiguration(resourceId, context);
    if (
      (usage?.creditsPerUsage ?? configuration.creditsPerUsage) > 0 ||
      (usage?.sessionDurationCreditsPerMinute ?? configuration.creditsPerMinute) > 0 ||
      (usage?.operatingDurationCreditsPerMinute ?? configuration.creditsPerOperatingMinute) > 0 ||
      (usage?.meterRates
        ? usage.meterRates.some((meter) => meter.creditsPerUnit > 0)
        : await this.configurationStore.hasPricedMeter(resourceId, context))
    ) {
      return true;
    }

    const setAdditionalItemsFlowNodes = await this.resourceFlowsService.getNodes(
      resourceId,
      ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
      context,
    );
    if (setAdditionalItemsFlowNodes.length > 0) {
      return true;
    }

    return false;
  }

  /**
   * Settles the bill of an ended usage. With a caller-owned transaction the charge joins it and the caller
   * publishes it (`notifyResourceUsageCharge`) once it committed; without one the charge runs in its own unit of
   * work and is published after that committed.
   */
  public async chargeForResourceUsage(
    usage: BillableUsage,
    context?: BillingTransactionContext,
    /** The running time split among the sessions that shared the machine; sessions that never did bill by the minute. */
    operatingShare?: OperatingShare | null,
  ): Promise<BillingTransactionRecord | undefined> {
    if (context) {
      return await this.settleUsageCharge(usage, context, operatingShare);
    }

    return await this.unitOfWork.run(async (scope) => {
      const transaction = await this.settleUsageCharge(usage, scope, operatingShare);
      if (transaction) scope.afterCommit(() => this.notifyResourceUsageCharge(transaction.id));
      return transaction;
    });
  }

  private async settleUsageCharge(
    usage: BillableUsage,
    context: BillingTransactionContext,
    operatingShare?: OperatingShare | null,
  ): Promise<BillingTransactionRecord | undefined> {
    if (await this.ledgerStore.hasCompletedChargeForUsage(usage.id, context)) {
      throw new BadRequestException('Billing transaction already exists for this resource usage');
    }

    const configuration = await this.getResourceBillingConfiguration(usage.resource.id, context);

    const { rates, previous } = await this.partPricing(usage, configuration, context);
    const { creditsPerMinute: sessionDurationRate, creditsPerOperatingMinute: operatingDurationRate } = rates;
    // A part of a switched session may share the fee per use and the minute rounding with the parts before it.
    const part = usagePartCharges(usage, rates, previous);
    const {
      durationMs: sessionDurationMs,
      minutes: roundedMinutes,
      operatingMs: operatingDurationMs,
      operatingMinutes: roundedOperatingMinutes,
      flatCredits: creditsForSession,
    } = part;
    // Rounding a shared session's time up per person would create credit, so it is charged on exact shares.
    const sharedOperating = operatingShare?.shared ? operatingShare : null;
    const existing = await this.ledgerStore.findUsageTransaction(usage.id, context);
    const components = [
      toExactCredits(sessionDurationRate) * toExactCredits(roundedMinutes),
      sharedOperating
        ? toExactCredits(operatingDurationRate > 0 ? sharedOperating.credits : 0)
        : toExactCredits(operatingDurationRate) * toExactCredits(roundedOperatingMinutes),
      toExactCredits(creditsForSession),
      ...(existing?.items ?? []).map((item) => toExactCredits(item.unitPrice) * toExactCredits(item.quantity)),
    ];
    const grossCredits = components.reduce((sum, credits) => sum + credits, BigInt(0));

    if (grossCredits === BigInt(0) && !existing) return undefined;

    // A session without any charge leaves no bill: its pending one goes, unless a late meter correction needs it.
    // Charges that cancel out (a negative flow item against a session price) keep the bill at 0, with its items.
    if (existing && components.every((credits) => credits === BigInt(0))) {
      if (await this.ledgerStore.discardPendingUsageBill(usage.id, context)) {
        // An open billing page still lists the pending bill; it has no receipt, so nothing else is published.
        context.afterCommit(() => this.publishRemovedBill(existing, usage));
        return undefined;
      }
    }

    const billingFactor = usage.billingFactor ?? usage.user.billingFactor;
    const { amount: totalCredits, discount: billingFactorDiscountAmount } = applyPartBillingFactor(
      part.priorCredits,
      grossCredits,
      billingFactor,
    );

    const items: NewBillingTransactionItem[] = [
      { name: 'PER_SESSION', unitPrice: creditsForSession, quantity: 1 },
      { name: 'PER_MINUTE', durationMs: sessionDurationMs, unitPrice: sessionDurationRate, quantity: roundedMinutes },
    ];

    if (operatingDurationRate > 0 && sharedOperating) {
      const breakdown = operatingBreakdown(sharedOperating);
      items.push(
        breakdown.length
          ? {
              name: 'PER_ATTRIBUTABLE_OPERATING_MINUTE',
              durationMs: sharedOperating.shareMs,
              unitPrice: sharedOperating.credits,
              quantity: 1,
              allocation: { kind: 'operating-time' as const, segments: breakdown },
            }
          : // Without any running time there is nothing to show a share of; it reads like a solo session with none.
            {
              name: 'PER_ATTRIBUTABLE_OPERATING_MINUTE',
              durationMs: 0,
              unitPrice: operatingDurationRate,
              quantity: 0,
            },
      );
    } else if (operatingDurationRate > 0) {
      items.push({
        name: 'PER_ATTRIBUTABLE_OPERATING_MINUTE',
        durationMs: operatingDurationMs,
        unitPrice: operatingDurationRate,
        quantity: roundedOperatingMinutes,
      });
    }

    if (billingFactorDiscountAmount !== 0) {
      items.push({
        name: 'BILLING_FACTOR',
        description: `${billingFactor}%`,
        unitPrice: -billingFactorDiscountAmount,
        quantity: 1,
      });
    }

    return await this.ledgerStore.settleUsageCharge(
      {
        existing,
        userId: usage.userId as number,
        usageId: usage.id,
        amount: -totalCredits,
        items,
        audit: (transactionId) =>
          billingTransactionAuditEvent({
            transactionId,
            userId: existing?.userId ?? (usage.userId as number),
            amount: -totalCredits,
            status: BillingTransactionStatus.Completed,
            ...(existing ? { previousStatus: existing.status } : {}),
            source: 'resource-usage',
          }),
      },
      context,
    );
  }

  /**
   * The last part of a switched session may end without a charge while the session as a whole has one, so the removal
   * of its pending bill says what the session cost.
   */
  private publishRemovedBill(bill: BillingTransactionRecord, usage: BillableUsage): void | Promise<void> {
    if (usage.previousUsageId == null) return this.liveNotificationsService.notifyTransactionRemoved(bill);
    return this.ledgerStore
      .findSwitchedSessionCharge(usage.id, bill.userId)
      .catch((error) => {
        this.logger.warn(`Failed to read the switched session of usage ${usage.id}`, error);
        return null;
      })
      .then((switchedSession) =>
        this.liveNotificationsService.notifyTransactionRemoved(switchedSession ? { ...bill, switchedSession } : bill),
      );
  }

  /** Publish a completed charge only after its owning usage transaction has committed. */
  async notifyResourceUsageCharge(transactionId: number): Promise<void> {
    try {
      const receipt = await this.ledgerStore.findUsageReceipt(transactionId);
      if (!receipt) return;
      const { transaction, recipient, usage } = receipt;

      // A charge of one part must not read like the charge of the whole session.
      const switchedSession = transaction.resourceUsageId
        ? await this.ledgerStore.findSwitchedSessionCharge(transaction.resourceUsageId, transaction.userId)
        : null;
      bestEffortPush(
        this.liveNotificationsService.notifyTransactionUpdate(transaction, switchedSession),
        this.logger,
        `resource usage charge ${transactionId}`,
      );
      if (!recipient?.email || !usage || transaction.amount === 0) return;

      const configuration = await this.getConfiguration();
      await this.emailService.sendResourceUsageBillingSummaryEmail(
        recipient,
        transaction,
        usage,
        configuration.minorUnit,
        switchedSession?.continues === true,
      );
    } catch (error) {
      // A receipt delivery failure must not change an already committed charge.
      this.logger.warn(`Failed to publish resource usage charge ${transactionId}`, error);
    }
  }

  async getBalance(userId: number, context?: BillingTransactionContext): Promise<number> {
    return this.ledger.getBalance(userId, context);
  }

  /** Whether a session of the user runs whose cost is not in the balance yet. */
  async hasRunningSession(userId: number): Promise<boolean> {
    return this.ledgerStore.hasRunningUsageBill(userId);
  }

  async getTransactionIdForUsage(usageId: number, userId: number): Promise<number | null> {
    return this.ledger.getTransactionIdForUsage(usageId, userId);
  }

  async getHistory(
    userId: number,
    options: PaginationOptions & ListSort<BillingTransactionSortField>,
  ): Promise<BillingTransactionPage> {
    return this.ledger.getHistory(userId, options);
  }

  async getTransaction(transactionId: number, userId?: number): Promise<BillingTransactionDetail | null> {
    return this.ledger.getTransaction(transactionId, userId);
  }

  async getRefundableAmount(transaction: BillingTransactionRecord): Promise<number> {
    return this.ledger.getRefundableAmount(transaction);
  }

  async getResourceUsageCharge(resourceUsageId: number, userId: number): Promise<BillingTransactionRecord | null> {
    return this.ledger.getResourceUsageCharge(resourceUsageId, userId);
  }

  /** The user's charge of a switched session as far as the part `usageId`; null when it was never switched. */
  async getSwitchedSessionCharge(usageId: number, userId: number): Promise<SwitchedSessionCharge | null> {
    return this.ledgerStore.findSwitchedSessionCharge(usageId, userId);
  }

  /** How a running usage will be billed, with its owner; null when it does not run. */
  async getRunningPartBilling(usageId: number): Promise<(RunningPartBilling & { userId: number | null }) | null> {
    return this.unitOfWork.run(async (scope) => {
      const usage = await this.ledgerStore.findRunningUsagePricing(usageId, scope);
      if (!usage) return null;
      const configuration = await this.getResourceBillingConfiguration(usage.resourceId, scope);
      const { rates, previous } = await this.partPricing(usage, configuration, scope);
      return { userId: usage.userId, ...runningPartBilling(usage, rates, previous) };
    });
  }

  /**
   * The rates a usage part is billed at and the earlier parts it is rounded with, the same at settlement and for a
   * running estimate. Legacy sessions have no complete snapshot; they keep the configuration fallback.
   */
  private async partPricing(
    usage: Pick<
      BillableUsage,
      | 'previousUsageId'
      | 'projectSwitchCharging'
      | 'creditsPerUsage'
      | 'sessionDurationCreditsPerMinute'
      | 'operatingDurationCreditsPerMinute'
    >,
    configuration: ResourceBillingConfigurationRecord,
    context: BillingTransactionContext,
  ): Promise<{ rates: UsagePartRates; previous: ContinuedUsagePart[] }> {
    return {
      rates: {
        creditsPerUsage: usage.creditsPerUsage ?? configuration.creditsPerUsage,
        creditsPerMinute: usage.sessionDurationCreditsPerMinute ?? configuration.creditsPerMinute,
        creditsPerOperatingMinute: usage.operatingDurationCreditsPerMinute ?? 0,
      },
      previous: roundsWithPreviousParts(usage)
        ? await this.ledgerStore.findContinuedUsageParts(usage.previousUsageId as number, context)
        : [],
    };
  }

  async createManualTransaction(
    userId: number,
    initiatorId: number,
    amount: number,
    failOnInsufficientBalance = true,
  ): Promise<BillingTransactionRecord> {
    return this.ledger.createManualTransaction(userId, initiatorId, amount, failOnInsufficientBalance);
  }

  async refundTransaction(executingUserId: number, transactionId: number, data: RefundTransactionDto) {
    return this.ledger.refundTransaction(executingUserId, transactionId, data);
  }

  async setConfiguration(nextConfigurationData: SetBillingConfigurationDto): Promise<BillingConfigurationDto> {
    return this.ledger.setConfiguration(nextConfigurationData);
  }

  async getConfiguration(): Promise<BillingConfigurationDto> {
    return this.ledger.getConfiguration();
  }

  async getResourceBillingConfiguration(
    resourceId: number,
    context?: BillingTransactionContext,
  ): Promise<ResourceBillingConfigurationRecord> {
    return this.ledger.getResourceBillingConfiguration(resourceId, context);
  }

  async updateResourceBillingConfiguration(
    resourceId: number,
    data: UpdateResourceBillingConfigurationDto,
  ): Promise<ResourceBillingConfigurationRecord> {
    return this.ledger.updateResourceBillingConfiguration(resourceId, data);
  }
}
