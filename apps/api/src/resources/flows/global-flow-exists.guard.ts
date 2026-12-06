import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';

const MAX_ID = 2_147_483_647;
const isId = (value: number) => Number.isInteger(value) && value > 0 && value <= MAX_ID;

/**
 * Answers 404 for a flow that is not a global flow before a stream opens: an `@Sse()` handler that throws has already
 * sent status 200, so the check cannot wait for the handler. Checks the `flowId` route parameter when there is one,
 * and every `flowId` of the query.
 */
@Injectable()
export class GlobalFlowExistsGuard implements CanActivate {
  constructor(private readonly flows: NamedFlowsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { params, query } = context
      .switchToHttp()
      .getRequest<{ params: Record<string, string>; query?: Record<string, unknown> }>();
    const queried = query?.flowId === undefined ? [] : Array.isArray(query.flowId) ? query.flowId : [query.flowId];
    const flowIds = [...(params.flowId === undefined ? [] : [params.flowId]), ...queried].map(Number);
    if (flowIds.some((flowId) => !isId(flowId))) throw new NotFoundException('Flow not found');
    for (const flowId of flowIds) await this.flows.get(GLOBAL_FLOWS, flowId);
    return true;
  }
}
