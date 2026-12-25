import { Logger } from '@nestjs/common';
import {
  FlowNodeRecord,
  ResourceHealthHeartbeatNodeDataSchema,
  ResourceHealthSource,
  ResourceHealthStatus,
} from '@attraccess/application-models';
import { ResourceHealthService } from '../../health/resource-health.service';
import { NodeExecutionContext, NodeExecutor, NodeProcessingResult } from './node-executor.interface';
import { globalHeartbeatKey, heartbeatKey, requireRunResourceId } from './flow.utils';

/**
 * Records a heartbeat from an output node: stamps the shared last-seen map and
 * reports HEALTHY. The last-seen map is owned by the executor service (also used
 * by the heartbeat-timeout cron), so it is injected by reference.
 */
export class HealthHeartbeatExecutor implements NodeExecutor {
  private readonly logger = new Logger(HealthHeartbeatExecutor.name);

  constructor(
    private readonly resourceHealthService: ResourceHealthService,
    private readonly heartbeatLastSeen: Map<string, Date>,
  ) {}

  async execute(node: FlowNodeRecord, input: object, ctx: NodeExecutionContext): Promise<NodeProcessingResult> {
    const parsed = ResourceHealthHeartbeatNodeDataSchema.safeParse(node.data ?? {});
    if (!parsed.success) {
      this.logger.warn(`Heartbeat node ${node.id} has invalid data: ${parsed.error.message}`);
      return { payload: input };
    }
    const normalizedIdentifier = (parsed.data.identifier ?? '').trim();
    const resourceId = requireRunResourceId(node, ctx);
    const now = new Date();

    // Global-flow beats are kept per node, apart from the resource's own heartbeat nodes.
    const key =
      node.resourceId == null
        ? globalHeartbeatKey(node.id, resourceId, normalizedIdentifier)
        : heartbeatKey(resourceId, normalizedIdentifier);
    // A test of an unsaved global flow runs once: it must not make the saved node watch this resource.
    if (node.resourceId != null || !node.testRunId) this.heartbeatLastSeen.set(key, now);

    await this.resourceHealthService.reportHealth({
      resourceId: resourceId,
      identifier: normalizedIdentifier,
      status: ResourceHealthStatus.HEALTHY,
      reason: null,
      source: ResourceHealthSource.HEARTBEAT,
      reportedAt: now,
    });

    return { payload: input };
  }
}
