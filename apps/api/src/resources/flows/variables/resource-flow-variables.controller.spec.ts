import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ResourceFlowVariableScope } from '@attraccess/application-models';
import { ResourceFlowVariablesController } from './resource-flow-variables.controller';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';

describe('ResourceFlowVariablesController', () => {
  let controller: ResourceFlowVariablesController;
  let service: jest.Mocked<ResourceFlowVariablesService>;

  beforeEach(async () => {
    const now = new Date();
    service = {
      list: jest.fn(async () => [
        {
          id: 1,
          scope: ResourceFlowVariableScope.RESOURCE,
          resourceId: 5,
          flowId: null,
          key: 'a',
          value: '"x"',
          valueType: 'string',
          createdAt: now,
          updatedAt: now,
          resource: null,
        } as never,
      ]),
      parseValue: jest.fn((row: { value: string }) => JSON.parse(row.value)),
      set: jest.fn(),
      delete: jest.fn(),
    } as unknown as jest.Mocked<ResourceFlowVariablesService>;

    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceFlowVariablesController],
      providers: [
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
        { provide: ResourceFlowVariablesService, useValue: service },
      ],
    }).compile();

    controller = moduleRef.get(ResourceFlowVariablesController);
  });

  it('lists variables for resource', async () => {
    const result = await controller.list(5);
    expect(service.list).toHaveBeenCalledWith({ resourceId: 5, flowId: null });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ scope: ResourceFlowVariableScope.RESOURCE, key: 'a', value: 'x' });
  });

  const req = { user: { id: 9, authenticationMethod: 'api-token', apiTokenId: 3 } } as never;
  const actor = { id: 9, authenticationMethod: 'api-token', apiTokenId: 3 };

  it('upserts via PUT', async () => {
    await controller.upsert(5, ResourceFlowVariableScope.GLOBAL, 'k', { value: { foo: 1 } }, req);
    expect(service.set).toHaveBeenCalledWith(
      ResourceFlowVariableScope.GLOBAL,
      { resourceId: 5, flowId: null },
      'k',
      { foo: 1 },
      { resourceId: 5, globalFlowId: null, flowId: null },
      { actor, resourceId: 5, flow: null },
    );
  });

  it('upsert resolves resource scope to its resource id', async () => {
    await controller.upsert(7, ResourceFlowVariableScope.RESOURCE, 'k', { value: 'v' }, req);
    expect(service.set).toHaveBeenCalledWith(
      ResourceFlowVariableScope.RESOURCE,
      { resourceId: 7, flowId: null },
      'k',
      'v',
      { resourceId: 7, globalFlowId: null, flowId: null },
      { actor, resourceId: 7, flow: null },
    );
  });

  it('deletes via DELETE', async () => {
    await controller.remove(5, ResourceFlowVariableScope.GLOBAL, 'k', req);
    expect(service.delete).toHaveBeenCalledWith(
      ResourceFlowVariableScope.GLOBAL,
      { resourceId: 5, flowId: null },
      'k',
      { actor, resourceId: 5, flow: null },
    );
  });

  it('answers 400 for the flow scope, which has its own routes under the flow', async () => {
    await expect(controller.upsert(5, ResourceFlowVariableScope.FLOW, 'k', { value: 1 }, req)).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.remove(5, ResourceFlowVariableScope.FLOW, 'k', req)).rejects.toThrow(BadRequestException);
    expect(service.set).not.toHaveBeenCalled();
    expect(service.delete).not.toHaveBeenCalled();
  });
});
