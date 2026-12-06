import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { flowsOfResource, NamedFlowsService } from './named-flows.service';

const MAX_ID = 2_147_483_647;
const isId = (value: number) => Number.isInteger(value) && value > 0 && value <= MAX_ID;

/**
 * Answers 404 for a resource or flow that does not exist, or a flow that is not the resource's own, before a stream
 * opens: an `@Sse()` handler that throws has already sent status 200, so the check cannot wait for the handler.
 * Checks the `flowId` route parameter when there is one, and every `flowId` of the query.
 */
@Injectable()
export class ResourceFlowExistsGuard implements CanActivate {
  constructor(private readonly flows: NamedFlowsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { params, query } = context
      .switchToHttp()
      .getRequest<{ params: Record<string, string>; query?: Record<string, unknown> }>();
    const resourceId = Number(params.resourceId);
    if (!isId(resourceId)) throw new NotFoundException('Flow not found');
    const owner = flowsOfResource(resourceId);

    const queried = query?.flowId === undefined ? [] : Array.isArray(query.flowId) ? query.flowId : [query.flowId];
    const flowIds = [...(params.flowId === undefined ? [] : [params.flowId]), ...queried].map(Number);
    if (flowIds.some((flowId) => !isId(flowId))) throw new NotFoundException('Flow not found');

    // Lists the resource's flows when no flow is named, which answers 404 for a resource that does not exist.
    if (flowIds.length === 0) await this.flows.list(owner);
    for (const flowId of flowIds) await this.flows.get(owner, flowId);
    return true;
  }
}
