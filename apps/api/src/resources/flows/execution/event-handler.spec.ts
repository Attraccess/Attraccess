/* eslint-disable @typescript-eslint/no-explicit-any */
import { ResourceFlowsExecutorService } from './resource-flows-executor.service';
import { ResourceSessionStartedEvent } from '../../usage/events/resource-usage.events';
import { ResourceType, ResourceUsageAction, UsageSession } from '@attraccess/application-models';
import { FlowExecutionError } from '../errors/flow-execution.error';
import { ExternalEffectFailureError } from '../errors/external-effect-failure.error';
import { Test } from '@nestjs/testing';
import { privateUserRecord } from '../../../users-and-auth/users/user-summary.test-fixture';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';

describe('ResourceFlowsExecutorService – handleResourceSessionStartedEvent', () => {
  let service: ResourceFlowsExecutorService;
  let triggerResourceUsageNodeSpy: jest.SpyInstance;

  const mockResource = {
    id: 1,
    name: 'Test Door',
    type: ResourceType.Door,
    metadata: null,
  } as unknown as UsageSession['resource'];

  const mockUser = {
    id: 1,
    username: 'testuser',
    externalIdentifier: 'ext-1',
  };

  function makeUsage(action: ResourceUsageAction): UsageSession {
    return {
      id: 100,
      resourceId: 1,
      userId: 1,
      usageAction: action,
      startTime: new Date('2025-01-01T00:00:00Z'),
      endTime: new Date('2025-01-01T00:00:01Z'),
      resource: mockResource,
      user: mockUser,
    } as unknown as UsageSession;
  }

  beforeEach(() => {
    service = Object.create(ResourceFlowsExecutorService.prototype);
    (service as any).logger = {
      log: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    };
    (service as any).flowStore = { findTriggerNodesForResource: jest.fn().mockResolvedValue([]) };

    triggerResourceUsageNodeSpy = jest.spyOn(service as any, 'triggerResourceUsageNode').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should skip flow execution for Usage actions', async () => {
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.Usage));
    await service.handleResourceSessionStartedEvent(event);
    expect(triggerResourceUsageNodeSpy).not.toHaveBeenCalled();
  });

  it('should trigger flow for DoorLock action', async () => {
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorLock));
    await service.handleResourceSessionStartedEvent(event);
    expect(triggerResourceUsageNodeSpy).toHaveBeenCalledWith(
      1,
      'input.resource.door.locked',
      expect.objectContaining({ resource: expect.objectContaining({ id: 1 }) }),
    );
  });

  it('should trigger flow for DoorUnlock action', async () => {
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlock));
    await service.handleResourceSessionStartedEvent(event);
    expect(triggerResourceUsageNodeSpy).toHaveBeenCalledWith(
      1,
      'input.resource.door.unlocked',
      expect.objectContaining({ resource: expect.objectContaining({ id: 1 }) }),
    );
  });

  it('should trigger flow for DoorUnlatch action', async () => {
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlatch));
    await service.handleResourceSessionStartedEvent(event);
    expect(triggerResourceUsageNodeSpy).toHaveBeenCalledWith(
      1,
      'input.resource.door.unlatched',
      expect.objectContaining({ resource: expect.objectContaining({ id: 1 }) }),
    );
  });

  it('should re-throw FlowExecutionError from DoorLock flow with correct type', async () => {
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(new FlowExecutionError('Door access denied'));
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorLock));
    await expect(service.handleResourceSessionStartedEvent(event)).rejects.toThrow(FlowExecutionError);
  });

  it('should re-throw FlowExecutionError from DoorLock flow with correct message', async () => {
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(new FlowExecutionError('Door access denied'));
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorLock));
    await expect(service.handleResourceSessionStartedEvent(event)).rejects.toThrow(
      'FLOW_EXECUTION_ERROR: Door access denied',
    );
  });

  it('should re-throw FlowExecutionError from DoorUnlock flow', async () => {
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(new FlowExecutionError('Unlock forbidden'));
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlock));
    await expect(service.handleResourceSessionStartedEvent(event)).rejects.toThrow(FlowExecutionError);
  });

  it('should re-throw FlowExecutionError from DoorUnlatch flow', async () => {
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(new FlowExecutionError('Unlatch error'));
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlatch));
    await expect(service.handleResourceSessionStartedEvent(event)).rejects.toThrow(FlowExecutionError);
  });

  it('re-throws a failed external effect set to fail the flow', async () => {
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(
      new ExternalEffectFailureError('The device reported a fault', new Error('fault')),
    );
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlock));
    await expect(service.handleResourceSessionStartedEvent(event)).rejects.toThrow(ExternalEffectFailureError);
  });

  it('logs other flow errors without failing the door action, like a usage start', async () => {
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(new Error('Database unavailable'));
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorLock));
    await expect(service.handleResourceSessionStartedEvent(event)).resolves.toBeUndefined();
    expect((service as any).logger.error).toHaveBeenCalledWith(
      'Failed to handle resource usage event',
      expect.any(String),
    );
  });

  it('hands a failed external effect back to the door action that emitted the event', async () => {
    jest.spyOn(service, 'onModuleInit').mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot()],
      providers: [{ provide: ResourceFlowsExecutorService, useValue: service }],
    }).compile();
    await module.init();
    try {
      triggerResourceUsageNodeSpy.mockRejectedValueOnce(
        new ExternalEffectFailureError('The device reported a fault', new Error('fault')),
      );
      const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlock));

      await expect(module.get(EventEmitter2).emitAsync(ResourceSessionStartedEvent.EVENT_NAME, event)).rejects.toThrow(
        'The device reported a fault',
      );
    } finally {
      await module.close();
    }
  });

  it('should log error before re-throwing', async () => {
    const error = new FlowExecutionError('Custom error message');
    triggerResourceUsageNodeSpy.mockRejectedValueOnce(error);
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorLock));

    await expect(service.handleResourceSessionStartedEvent(event)).rejects.toThrow();
    expect((service as any).logger.error).toHaveBeenCalledWith(
      'Failed to handle resource usage event',
      expect.any(String),
    );
  });

  it('should include event data in flow payload for DoorLock', async () => {
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorLock));
    await service.handleResourceSessionStartedEvent(event);

    const payload = triggerResourceUsageNodeSpy.mock.calls[0][2];
    expect(payload).toMatchObject({
      event: { timestamp: expect.any(String) },
      usage: { start: expect.any(String), end: expect.any(String) },
      user: { id: 1, username: 'testuser', externalIdentifier: 'ext-1' },
      resource: { id: 1, name: 'Test Door', metadata: null },
    });
  });

  it('should include event data in flow payload for DoorUnlock', async () => {
    const event = new ResourceSessionStartedEvent(makeUsage(ResourceUsageAction.DoorUnlock));
    await service.handleResourceSessionStartedEvent(event);

    const payload = triggerResourceUsageNodeSpy.mock.calls[0][2];
    expect(payload).toMatchObject({
      event: { timestamp: expect.any(String) },
      usage: { start: expect.any(String), end: expect.any(String) },
      user: { id: 1, username: 'testuser', externalIdentifier: 'ext-1' },
      resource: { id: 1, name: 'Test Door', metadata: null },
    });
  });

  it('keeps the external identifier for door systems and no other account field (ATT-1449)', async () => {
    const usage = { ...makeUsage(ResourceUsageAction.DoorUnlatch), user: privateUserRecord(1) } as UsageSession;
    await service.handleResourceSessionStartedEvent(new ResourceSessionStartedEvent(usage));

    const payload = triggerResourceUsageNodeSpy.mock.calls[0][2];
    expect(Object.keys(payload.user).sort()).toEqual(
      ['displayName', 'externalIdentifier', 'firstName', 'id', 'lastName', 'username'].sort(),
    );
    expect(payload.user.externalIdentifier).toBe('ext-1');
    expect(payload).not.toHaveProperty('billingTransaction');
    expect(JSON.stringify(payload)).not.toContain('@example.test');
  });

  it('should use endTime as event timestamp when available', async () => {
    const usage = makeUsage(ResourceUsageAction.DoorLock);
    usage.endTime = new Date('2025-06-15T10:30:00Z');
    const event = new ResourceSessionStartedEvent(usage);

    await service.handleResourceSessionStartedEvent(event);
    const payload = triggerResourceUsageNodeSpy.mock.calls[0][2];
    expect(payload.event.timestamp).toBe('2025-06-15T10:30:00.000Z');
  });

  it('should use startTime as event timestamp when endTime is null', async () => {
    const usage = makeUsage(ResourceUsageAction.DoorUnlock);
    usage.endTime = null;
    usage.startTime = new Date('2025-06-15T09:00:00Z');
    const event = new ResourceSessionStartedEvent(usage);

    await service.handleResourceSessionStartedEvent(event);
    const payload = triggerResourceUsageNodeSpy.mock.calls[0][2];
    expect(payload.event.timestamp).toBe('2025-06-15T09:00:00.000Z');
  });
});
