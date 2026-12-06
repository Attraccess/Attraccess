import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { GlobalFlowExistsGuard } from './global-flow-exists.guard';
import { NamedFlowsService } from './named-flows.service';

const contextOf = (params: Record<string, string>, query: Record<string, unknown> = {}) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ params, query }) }) }) as unknown as ExecutionContext;

describe('GlobalFlowExistsGuard', () => {
  const get = jest.fn();
  const guard = new GlobalFlowExistsGuard({ get } as unknown as NamedFlowsService);

  beforeEach(() => get.mockReset().mockResolvedValue({}));

  it('lets a stream of all global flows through without a lookup', async () => {
    await expect(guard.canActivate(contextOf({}))).resolves.toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it('checks the flow of the route and every flow of the query among the global flows', async () => {
    await expect(guard.canActivate(contextOf({ flowId: '3' }, { flowId: ['4', '5'] }))).resolves.toBe(true);

    expect(get.mock.calls).toEqual([
      [{ scope: 'global' }, 3],
      [{ scope: 'global' }, 4],
      [{ scope: 'global' }, 5],
    ]);
  });

  it('answers 404 for a flow that is not a global flow', async () => {
    get.mockRejectedValue(new NotFoundException());

    await expect(guard.canActivate(contextOf({}, { flowId: '9' }))).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['abc', '0', '99999999999999999999'])('answers 404 for the flow id %s without a lookup', async (id) => {
    await expect(guard.canActivate(contextOf({ flowId: id }))).rejects.toBeInstanceOf(NotFoundException);
    expect(get).not.toHaveBeenCalled();
  });
});
