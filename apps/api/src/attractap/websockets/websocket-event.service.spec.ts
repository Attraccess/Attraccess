import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test, TestingModule } from '@nestjs/testing';
import { HEALTH_REASON_LIST_INTERVAL_MS, WebSocketEventService } from './websocket-event.service';
import { AttractapGateway } from './websocket.gateway';
import { ReaderDeletedEvent, ReaderTimeZoneChangedEvent, ReaderUpdatedEvent } from '../events';
import {
  ResourceSessionStartedEvent,
  ResourceUsageProjectReassignedEvent,
  ResourceUsageProjectSwitchedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionExtendedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../../resources/usage/events/resource-usage.events';
import { ResourceChangedEvent } from '../../resources/events/resource-changed.event';
import { ResourceMaintenanceChangedEvent } from '../../resources/maintenances/events/resource-maintenance-changed.event';
import { ResourceMaintenanceStartedEvent } from '../../resources/maintenances/events/resource-maintenance-started.event';
import { ResourceMaintenanceRequestCreatedEvent } from '../../resources/maintenances/events/maintenance-request-created.event';
import { ResourceMaintenanceRequestResolvedEvent } from '../../resources/maintenances/events/maintenance-request-resolved.event';
import { ResourceHealthReasonChangedEvent } from '../../resources/health/events/resource-health-reason-changed.event';
import { ResourceHealthChangedEvent } from '../../resources/health/events/resource-health-changed.event';
import { ResourceIntroducerChangedEvent } from '../../resources/introducers/events/resource-introducer-changed.event';
import { ResourceHealthStatus } from '@attraccess/application-models';
import { ResourceGroupIntroducerChangedEvent } from '../../resources/groups/introducers/events/resource-group-introducer-changed.event';
import { ResourceGroupIntroductionChangedEvent } from '../../resources/groups/introductions/events/resource-group-introduction-changed.event';
import { ResourceGroupsService } from '../../resources/groups/resourceGroups.service';
import { ResourceGroupNotFoundException } from '../../resources/groups/errors/groupNotFound.error';

describe('WebSocketEventService', () => {
  let service: WebSocketEventService;
  let gateway: jest.Mocked<
    Pick<
      AttractapGateway,
      | 'sendResourceList'
      | 'disconnectReader'
      | 'sendResourceListToReadersWithResources'
      | 'sendResourceListToLocalReadersWithResources'
    >
  >;
  let resourceGroupsService: jest.Mocked<Pick<ResourceGroupsService, 'getOne'>>;

  beforeEach(async () => {
    gateway = {
      sendResourceList: jest.fn().mockResolvedValue(undefined),
      disconnectReader: jest.fn().mockResolvedValue(undefined),
      sendResourceListToReadersWithResources: jest.fn().mockResolvedValue(undefined),
      sendResourceListToLocalReadersWithResources: jest.fn(),
    };
    resourceGroupsService = {
      getOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebSocketEventService,
        {
          provide: AttractapGateway,
          useValue: gateway,
        },
        {
          provide: ResourceGroupsService,
          useValue: resourceGroupsService,
        },
      ],
    }).compile();

    service = module.get(WebSocketEventService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('onReaderUpdated', () => {
    it('calls sendResourceList with the reader id', async () => {
      const event = { reader: { id: 42 } } as ReaderUpdatedEvent;
      await service.onReaderUpdated(event);
      expect(gateway.sendResourceList).toHaveBeenCalledWith(42);
    });
  });

  describe('onReaderTimeZoneChanged', () => {
    it('resends the resource list of that reader, whose session start times follow the zone', async () => {
      await service.onReaderTimeZoneChanged(new ReaderTimeZoneChangedEvent(42));
      expect(gateway.sendResourceList).toHaveBeenCalledWith(42);
    });

    it('logs instead of failing when the resend fails', async () => {
      gateway.sendResourceList.mockRejectedValueOnce(new Error('Reader not found: 42'));
      await expect(service.onReaderTimeZoneChanged(new ReaderTimeZoneChangedEvent(42))).resolves.toBeUndefined();
    });
  });

  describe('onReaderDeleted', () => {
    it('calls disconnectReader with the reader id', async () => {
      const event = { readerId: 7 } as ReaderDeletedEvent;
      await service.onReaderDeleted(event);
      expect(gateway.disconnectReader).toHaveBeenCalledWith(7);
    });
  });

  describe('onResourceUsage', () => {
    it('calls sendResourceListToReadersWithResources with the resource id', async () => {
      const event = { usage: { resource: { id: 10 } } } as unknown as ResourceSessionStartedEvent;
      await service.onResourceUsage(event);
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([10]);
    });
  });

  it('refreshes reader ownership when a usage session ends from another client', async () => {
    const event = { usage: { resourceId: 10 } } as ResourceUsageSessionEndedEvent;
    await service.onResourceUsageEnded(event);
    expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([10]);
  });

  it('sends the new deadline to the readers of the machine when a session is extended', async () => {
    const event = new ResourceUsageSessionExtendedEvent({ id: 3, resourceId: 12 } as never);
    await service.onResourceUsageExtended(event);
    expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([12]);
  });

  // ATT-1421: the reader shows the project of the running session, so both ways of changing it need a new list.
  describe('when the project of a running session changes', () => {
    /** The service in a module with the app's event emitter, so an emitted event reaches it through @OnEvent. */
    async function listening() {
      const moduleRef = await Test.createTestingModule({
        imports: [EventEmitterModule.forRoot()],
        providers: [
          WebSocketEventService,
          { provide: AttractapGateway, useValue: gateway },
          { provide: ResourceGroupsService, useValue: resourceGroupsService },
        ],
      }).compile();
      const app = moduleRef.createNestApplication();
      await app.init();
      return { app, events: app.get(EventEmitter2) };
    }

    it.each([
      [
        'moved as a whole',
        ResourceUsageProjectReassignedEvent.EVENT_NAME,
        new ResourceUsageProjectReassignedEvent(12, 42, 3, 1, 2, new Date()),
      ],
      [
        'split',
        ResourceUsageProjectSwitchedEvent.EVENT_NAME,
        new ResourceUsageProjectSwitchedEvent(12, 42, 3, 4, 1, 2, new Date()),
      ],
    ])('sends the readers of the machine a new list when it is %s', async (_how, eventName, event) => {
      const { app, events } = await listening();

      await events.emitAsync(eventName, event);

      expect(gateway.sendResourceListToReadersWithResources.mock.calls).toEqual([[[12]]]);
      await app.close();
    });
  });

  describe('onResourceUsageTakenOver', () => {
    it('calls sendResourceListToReadersWithResources with the resource id', async () => {
      const event = { resource: { id: 20 } } as unknown as ResourceUsageSessionTakenOverEvent;
      await service.onResourceUsageTakenOver(event);
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([20]);
    });
  });

  describe('onResourceChanged', () => {
    it('calls sendResourceListToReadersWithResources with the resource id', async () => {
      const event = new ResourceChangedEvent(30);
      await service.onResourceChanged(event);
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([30]);
    });
  });

  describe('onResourceMaintenanceChanged', () => {
    it('calls sendResourceListToReadersWithResources with the resource id', async () => {
      const event = { resourceId: 40 } as ResourceMaintenanceChangedEvent;
      await service.onResourceMaintenanceChanged(event);
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([40]);
    });
  });

  describe('onResourceMaintenanceStarted', () => {
    it("pushes the resource list to this instance's readers only", () => {
      service.onResourceMaintenanceStarted(new ResourceMaintenanceStartedEvent([40, 41]));
      expect(gateway.sendResourceListToLocalReadersWithResources).toHaveBeenCalledWith([40, 41]);
      expect(gateway.sendResourceListToReadersWithResources).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['a problem report was filed', new ResourceMaintenanceRequestCreatedEvent(45, 1)],
    ['a problem report was resolved', new ResourceMaintenanceRequestResolvedEvent(45, 1)],
    ['a fault has another reason', new ResourceHealthReasonChangedEvent(45)],
  ])('sends a new list when %s', async (_case, event) => {
    const app = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot()],
      providers: [
        WebSocketEventService,
        { provide: AttractapGateway, useValue: gateway },
        { provide: ResourceGroupsService, useValue: resourceGroupsService },
      ],
    }).compile();
    await app.init();
    app.get(EventEmitter2).emit((event.constructor as unknown as { EVENT_NAME: string }).EVENT_NAME, event);
    expect(gateway.sendResourceListToReadersWithResources.mock.calls).toEqual([[[45]]]);
    await app.close();
  });

  it('sends at most one list per interval for a fault whose reason keeps changing, with the latest at its end', () => {
    jest.useFakeTimers();
    try {
      const lists = gateway.sendResourceListToReadersWithResources;
      for (let report = 0; report < 5; report++) {
        service.onResourceHealthReasonChanged(new ResourceHealthReasonChangedEvent(45));
      }
      service.onResourceHealthReasonChanged(new ResourceHealthReasonChangedEvent(46));
      expect(lists.mock.calls).toEqual([[[45]], [[46]]]);
      jest.advanceTimersByTime(HEALTH_REASON_LIST_INTERVAL_MS);
      expect(lists.mock.calls).toEqual([[[45]], [[46]], [[45]]]);
      jest.advanceTimersByTime(HEALTH_REASON_LIST_INTERVAL_MS * 3);
      expect(lists).toHaveBeenCalledTimes(3);
      service.onResourceHealthReasonChanged(new ResourceHealthReasonChangedEvent(45));
      expect(lists).toHaveBeenCalledTimes(4);
    } finally {
      jest.useRealTimers();
    }
  });

  describe('onResourceHealthChanged', () => {
    it('calls sendResourceListToReadersWithResources with the resource id', async () => {
      const event = new ResourceHealthChangedEvent(
        50,
        '',
        ResourceHealthStatus.HEALTHY,
        null,
        ResourceHealthStatus.UNHEALTHY,
      );
      await service.onResourceHealthChanged(event);
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([50]);
    });
  });

  describe('onResourceGroupIntroducerChanged', () => {
    it('refreshes each affected reader once for the resources in the group', async () => {
      resourceGroupsService.getOne.mockResolvedValue({ resources: [{ id: 60 }, { id: 70 }] } as unknown as Awaited<
        ReturnType<ResourceGroupsService['getOne']>
      >);

      await service.onResourceGroupIntroducerChanged(new ResourceGroupIntroducerChangedEvent(5));

      expect(resourceGroupsService.getOne).toHaveBeenCalledWith({ id: 5 }, ['resources']);
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([60, 70]);
    });

    it('does not refresh readers when the group no longer exists', async () => {
      resourceGroupsService.getOne.mockRejectedValue(new ResourceGroupNotFoundException({ id: 5 }));

      await expect(
        service.onResourceGroupIntroducerChanged(new ResourceGroupIntroducerChangedEvent(5)),
      ).resolves.toBeUndefined();

      expect(gateway.sendResourceListToReadersWithResources).not.toHaveBeenCalled();
    });

    it('refreshes resources removed from or added to a group', async () => {
      await service.onResourceGroupIntroductionChanged(new ResourceGroupIntroductionChangedEvent(5, [60]));

      expect(resourceGroupsService.getOne).not.toHaveBeenCalled();
      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([60]);
    });
  });

  describe('onResourceIntroducerChanged', () => {
    it('refreshes readers for the affected resource', async () => {
      await service.onResourceIntroducerChanged(new ResourceIntroducerChangedEvent(60, 10));

      expect(gateway.sendResourceListToReadersWithResources).toHaveBeenCalledWith([60]);
    });
  });
});
