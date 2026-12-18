// Writes the device's own name (Basic Information NodeLabel, or a bridged device's). Attraccess keeps no name of its
// own: the written label is what every controller of the device sees.
import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { conflict, sidecarFailure } from '../fabric/errors';
import { DeviceAuditService } from './audit.service';
import { MatterChangeBus } from './change-bus';
import { MatterDeviceReadService } from './live.service';
import type { LabelInput } from './schemas';

/** A write waits for the device: longer than the client's default deadline. */
const DEVICE_TIMEOUT_MS = 15_000;

function labelFailure(error: SidecarClientError) {
  if (error.code === 'label_not_writable') {
    return conflict('label_not_writable', 'This part of the device has no name that can be written.');
  }
  if (error.code === 'not_found') {
    return new NotFoundException({ code: 'not_found', message: 'There is no such device or part in the fabric.' });
  }
  if (error.code === 'label_rejected') {
    return conflict(
      'label_rejected',
      'The device refused this name. It may be too long or contain characters the device does not accept.',
    );
  }
  if (error.code === 'device_unreachable') return conflict('device_unreachable', 'The device could not be reached.');
  if (error.code === 'timeout') {
    return conflict('timeout', 'The device did not answer in time. Check its name before trying again.');
  }
  return sidecarFailure(error);
}

@Injectable()
export class MatterLabelService {
  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
  ) {}

  async write(nodeId: string, { endpointId, label }: LabelInput, principal: PluginAuditPrincipal | null) {
    const before = await this.reads.subject(nodeId, endpointId);
    try {
      await this.connectionService.connection.request('nodes.label.write', {
        params: { nodeId },
        body: { endpointId, label },
        timeoutMs: DEVICE_TIMEOUT_MS,
      });
    } catch (error) {
      throw error instanceof SidecarClientError ? labelFailure(error) : error;
    }
    this.changes.inventoryChanged();
    // The subject carries the new name; the old one is kept beside it.
    const previous = before.device?.nodeLabel;
    const subject = { ...before, device: before.device && { ...before.device, nodeLabel: label || null } };
    await this.audit.record('matter.node_label_changed', principal, subject, {
      category: 'operational',
      ...(previous ? { previousNodeLabel: previous } : {}),
    });
    return { nodeId, endpointId, label };
  }
}
