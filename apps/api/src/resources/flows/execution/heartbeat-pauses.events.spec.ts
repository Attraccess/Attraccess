import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { FlowDefinitionsChangedEvent } from '../events/flow-definitions-changed.event';
import { ResourceFlowsExecutorService } from './resource-flows-executor.service';

// An edit can be shorter than the minute between two heartbeat checks: only the event tells of it (ATT-1900).
it('has the heartbeat monitor look at the edited flows when a Nest event tells that an edit began or ended', async () => {
  const monitor = { trackHeartbeatPauses: jest.fn(async () => undefined) };
  const executor = Object.assign(Object.create(ResourceFlowsExecutorService.prototype), { monitor });
  const module = await Test.createTestingModule({
    imports: [EventEmitterModule.forRoot()],
    providers: [{ provide: ResourceFlowsExecutorService, useValue: executor }],
  }).compile();
  await module.init();
  try {
    await module
      .get(EventEmitter2)
      .emitAsync(FlowDefinitionsChangedEvent.EVENT_NAME, new FlowDefinitionsChangedEvent());
    expect(monitor.trackHeartbeatPauses).toHaveBeenCalledTimes(1);
  } finally {
    await module.close();
  }
});
