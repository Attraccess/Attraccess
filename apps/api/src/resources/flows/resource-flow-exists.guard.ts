import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { flowsOfResource, NamedFlowsService } from './named-flows.service';

const MAX_ID = 2_147_483_647;
const isId = (value: number) => Number.isInteger(value) && value > 0 && value <= MAX_ID;

/**
 * Answers 404 for a flow that is not the resource's own before a stream opens: an `@Sse()` handler that throws has
 * already sent status 200, so the check cannot wait for the handler.
 */
@Injectable()
export class ResourceFlowExistsGuard implements CanActivate {
  constructor(private readonly flows: NamedFlowsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { params } = context.switchToHttp().getRequest<{ params: Record<string, string> }>();
    const resourceId = Number(params.resourceId);
    const flowId = Number(params.flowId);
    if (!isId(resourceId) || !isId(flowId)) throw new NotFoundException('Flow not found');
    await this.flows.get(flowsOfResource(resourceId), flowId);
    return true;
  }
}
