// Manages resource health state tracking with mutable status and source lifecycle tracking
// FEATURE: Resource health monitoring system for subsystem-level status tracking
import { NotFoundException } from '@nestjs/common';
import { ResourceHealthStatus } from '@attraccess/application-models';
import { ResourceHealthChangedEvent } from './events/resource-health-changed.event';
import { AuditActor, SYSTEM_AUDIT_ACTOR } from '../../audit/recorder/audit-event';
import type { ResourceHealthService } from './resource-health.service';

interface ResourceHealthServiceResourceHealthClearContext {
  store: ResourceHealthService['store'];
  audit: ResourceHealthService['audit'];
  logger: ResourceHealthService['logger'];
  eventEmitter: ResourceHealthService['eventEmitter'];
}
export async function clearEntry(
  context: ResourceHealthServiceResourceHealthClearContext,
  resourceId: number,
  entryId: number,
  auditOrigin: AuditActor = SYSTEM_AUDIT_ACTOR,
): Promise<void> {
  const entry = await context.store.findEntry(resourceId, entryId);
  // Somebody else may remove it in between; only one of the two is told and audited as the one who did.
  if (!entry || !(await context.store.removeEntry(entry.id))) {
    throw new NotFoundException(`Health entry ${entryId} not found for resource ${resourceId}`);
  }

  if (entry.status === ResourceHealthStatus.UNHEALTHY) {
    await context.audit.record({
      domain: 'resource',
      action: 'health.transition',
      actor: auditOrigin,
      subject: { type: 'resource', id: resourceId },
      details: {
        previousStatus: entry.status,
        status: ResourceHealthStatus.HEALTHY,
        healthSource: entry.source,
      },
    });
    context.logger.log(
      `Resource ${resourceId} health entry cleared (identifier="${entry.identifier}"): ${entry.status} -> cleared`,
    );
    context.eventEmitter.emit(
      ResourceHealthChangedEvent.EVENT_NAME,
      new ResourceHealthChangedEvent(resourceId, entry.identifier, ResourceHealthStatus.HEALTHY, null, entry.status),
    );
  }
}
