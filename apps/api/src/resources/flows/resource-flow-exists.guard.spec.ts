import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { NamedFlowsService } from './named-flows.service';
import { ResourceFlowExistsGuard } from './resource-flow-exists.guard';

const contextOf = (params: Record<string, string>, query: Record<string, unknown> = {}) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ params, query }) }) }) as unknown as ExecutionContext;

describe('ResourceFlowExistsGuard', () => {
  const get = jest.fn();
  const list = jest.fn();
  const guard = new ResourceFlowExistsGuard({ get, list } as unknown as NamedFlowsService);

  beforeEach(() => {
    get.mockReset().mockResolvedValue({});
    list.mockReset().mockResolvedValue([]);
  });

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

  it('checks every flow of the query and the resource when none is named', async () => {
    await expect(guard.canActivate(contextOf({ resourceId: '5' }, { flowId: ['3', '4'] }))).resolves.toBe(true);
    expect(get).toHaveBeenCalledTimes(2);
    expect(list).not.toHaveBeenCalled();

    await expect(guard.canActivate(contextOf({ resourceId: '5' }))).resolves.toBe(true);
    expect(list).toHaveBeenCalledWith({ scope: 'resource', resourceId: 5 });
  });

  it('answers 404 for a query flow of another resource', async () => {
    get.mockRejectedValue(new NotFoundException());

    await expect(guard.canActivate(contextOf({ resourceId: '5' }, { flowId: '9' }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
