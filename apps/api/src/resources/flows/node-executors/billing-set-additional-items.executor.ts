import { Logger } from '@nestjs/common';
import { BillingTransactionItemCreateSchema, FlowNodeRecord } from '@attraccess/application-models';
import type { ResourceUsageService } from '../../usage/sessions/resource-usage.service';
import { NoUsageSessionError } from '../errors/no-usage-session.error';
import { NodeExecutionContext, NodeExecutor, NodeProcessingResult } from './node-executor.interface';
import { triggeringUsageId } from './triggering-usage';
import { requireRunMachineId } from './flow.utils';
import { runWithRetry, type UnitOfWork } from '../../../database/unit-of-work';
import type { TransactionContext } from '../../../database/transaction-context';
import type { FlowBillingItemStore } from '../flow-billing-item-store.port';

export class BillingSetAdditionalItemsExecutor implements NodeExecutor {
  private readonly logger = new Logger(BillingSetAdditionalItemsExecutor.name);

  constructor(
    private readonly resourceUsageService: ResourceUsageService,
    private readonly billingItems: FlowBillingItemStore,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult> {
    const resourceId = await requireRunMachineId(node, ctx);
    const usageId = triggeringUsageId(input);
    const data = BillingTransactionItemCreateSchema.parse(node.data);

    this.logger.debug(
      `Processing billing set additional items node with data: ${JSON.stringify({ data, input }, null, 2)}`,
    );

    let externalReference = data.externalReference;
    if ('externalReference' in input && typeof input.externalReference === 'string') {
      externalReference = input.externalReference;
      if (data.externalReference) {
        this.logger.debug(`Compiling external reference template: ${data.externalReference}`);
        externalReference = ctx.compileTemplate(
          BillingTransactionItemCreateSchema.shape.externalReference.parse(data.externalReference),
          input,
        );
      }
    }

    let quantity = data.quantity;
    if ('quantity' in input) {
      this.logger.debug(`Compiling quantity template: ${input.quantity}`);
      const numberQuantity = BillingTransactionItemCreateSchema.shape.quantity.parse(input.quantity);
      quantity = numberQuantity;
    }

    const item = {
      name: data.name,
      description: data.description,
      externalReference,
      unitPrice: data.unitPrice,
      quantity,
    };
    // Without the billing module the node does nothing, also for a session that started with billing.
    if (!(await this.resourceUsageService.isBillingAvailable())) return { payload: item };
    if (ctx.lifecycleAttemptId) {
      await this.resourceUsageService.stageLifecycleBillingItem(ctx.lifecycleAttemptId, resourceId, usageId, {
        ...item,
        externalReference: externalReference ?? null,
      });
      return { payload: item };
    }

    const savePendingItem = async (context: TransactionContext): Promise<void> => {
      const usage = this.resourceUsageService;
      const runningIds = async () =>
        (await usage.getActiveSessionsForResource(resourceId, context)).map((session) => session.id);
      // The part the named session runs on as, else the newest session. Never the newest for a named session that
      // ended: that one can be somebody else's.
      let partId = usageId === undefined ? (await runningIds()).at(-1) : await usage.findLatestPartId(usageId, context);
      while (partId !== undefined) {
        const isRunning = (await runningIds()).includes(partId);
        if (isRunning && (await this.billingItems.addToPendingBill({ usageId: partId, resourceId }, item, context))) {
          return;
        }
        // Ended meanwhile: by a project split, which the session continues after, or for good.
        const latestId = await usage.findLatestPartId(partId, context);
        partId = latestId === partId ? undefined : latestId;
      }
      throw new NoUsageSessionError();
    };

    if (ctx.transactionManager) {
      await savePendingItem(ctx.transactionManager);
    } else if (this.unitOfWork.current()?.isOpen) {
      await this.unitOfWork.run((scope) => savePendingItem(scope));
    } else {
      // The bill row lock makes a delayed event wait for a finalization that already changed the bill. The unit only
      // reads and writes the bill, so a deadlock or serialization conflict is retried (bounded) from the start.
      await runWithRetry(this.unitOfWork, (scope) => savePendingItem(scope));
    }

    return { payload: item };
  }
}
