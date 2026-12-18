import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { DeviceAuditService } from '../devices/audit.service';
import { MatterChangeBus } from '../devices/change-bus';
import { MatterDeviceEventService } from '../devices/device-events.service';
import { factsOf, MatterDeviceReadService } from '../devices/live.service';
import { conflict } from '../fabric/errors';
import { failureReason, removalFailure } from './errors';
import { MatterOperationGate } from './operation-gate';
import type { RemoveInput } from './schemas';

/** Removal talks to the device (RemoveFabric): longer than the client's default deadline. */
const DEVICE_TIMEOUT_MS = 30_000;
/**
 * After a removal timed out the sidecar keeps waiting for the device for up to 30 s more and, on a late confirmation,
 * forgets the node then. The list is refreshed again after that window.
 */
const LATE_REFRESH_MS = 35_000;

export type RemovalResult = { nodeId: string; result: 'removed_from_fabric' | 'forgotten' };

/**
 * Removes a node from the Attraccess fabric. Normal removal sends RemoveFabric for this fabric to the reachable device
 * (other ecosystems' fabrics stay); force removal only makes the sidecar forget the node and never contacts the device.
 * Either way the device leaves the list; its history stays in the audit log. Never a factory reset.
 */
@Injectable()
export class MatterNodeRemovalService {
  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node'>,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
    @Inject(MatterOperationGate) private readonly gate: MatterOperationGate,
    @Inject(MatterDeviceEventService) private readonly events: Pick<MatterDeviceEventService, 'forget'>,
  ) {}

  async remove(nodeId: string, input: RemoveInput, principal: PluginAuditPrincipal | null): Promise<RemovalResult> {
    const release = this.gate.enter('removal');
    const departed = this.changes.expectDeparture(nodeId);
    try {
      if (this.connectionService.connection.status().state !== 'connected') {
        throw conflict('sidecar_unavailable', 'The Matter sidecar is not connected.');
      }
      // Read while the node is still there: the audit entry names it after it is gone.
      const live = await this.reads.node(nodeId);
      const subject = { type: 'matter.node', fabricId: live.fabricId, nodeId, device: factsOf(live.node) } as const;
      let result: RemovalResult['result'];
      try {
        ({ result } = await this.connectionService.connection.request('nodes.remove', {
          params: { nodeId },
          body: { force: input.mode === 'force' },
          timeoutMs: DEVICE_TIMEOUT_MS,
        }));
      } catch (error) {
        if (!(error instanceof SidecarClientError)) throw error;
        // The device may still complete the removal.
        if (error.code === 'timeout' || error.outcome === 'uncertain') {
          setTimeout(() => this.changes.inventoryChanged(), LATE_REFRESH_MS).unref();
        }
        await this.audit.record(
          'matter.node_removal_failed',
          principal,
          subject,
          { category: 'security', mode: input.mode, reason: failureReason(error) },
          'failed',
        );
        throw removalFailure(error);
      }
      this.changes.inventoryChanged();
      await this.audit.record(
        input.mode === 'force' ? 'matter.node_force_removed_from_fabric' : 'matter.node_removed_from_fabric',
        principal,
        subject,
        { category: 'security' },
      );
      await this.events.forget(live.fabricId, nodeId).catch(() => undefined);
      return { nodeId, result };
    } finally {
      departed();
      release();
    }
  }
}
