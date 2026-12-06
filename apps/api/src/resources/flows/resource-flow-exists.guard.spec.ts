import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { NamedFlowsService } from './named-flows.service';
import { ResourceFlowExistsGuard } from './resource-flow-exists.guard';

const contextOf = (params: Record<string, string>) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ params }) }) }) as unknown as ExecutionContext;

describe('ResourceFlowExistsGuard', () => {
  const get = jest.fn();
  const guard = new ResourceFlowExistsGuard({ get } as unknown as NamedFlowsService);

  beforeEach(() => get.mockReset().mockResolvedValue({}));

  it("lets a flow of the resource's own through", async () => {
    await expect(guard.canActivate(contextOf({ resourceId: '5', flowId: '3' }))).resolves.toBe(true);
    expect(get).toHaveBeenCalledWith({ scope: 'resource', resourceId: 5 }, 3);
  });

  it('answers 404 for a flow the resource does not have', async () => {
    get.mockRejectedValue(new NotFoundException());

    await expect(guard.canActivate(contextOf({ resourceId: '5', flowId: '9' }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each(['abc', '0', '1.5', '99999999999999999999'])('answers 404 for the flow id %s without a query', async (id) => {
    await expect(guard.canActivate(contextOf({ resourceId: '5', flowId: id }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(get).not.toHaveBeenCalled();
  });
});
