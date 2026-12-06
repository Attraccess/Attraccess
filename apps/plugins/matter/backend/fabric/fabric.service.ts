import type { OperationResponse } from '@attraccess/matter-contract';
import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { MatterOperationGate } from '../commissioning/operation-gate';
import { MatterConnectionService } from '../connection/connection.service';
import { DeviceAuditService } from '../devices/audit.service';
import { MatterChangeBus } from '../devices/change-bus';
import { MatterStorageService, type StorageState } from '../storage/service';
import { NOT_CONNECTED, conflict, sidecarFailure } from './errors';

export type FabricStatusView = {
  /** Whether the plugin is connected to the sidecar. */
  connected: boolean;
  storage: StorageState;
  /** The sidecar's fabric as it is now; `unknown` while it cannot say. */
  fabric: {
    state: 'uninitialized' | 'initialized' | 'unknown';
    fabricId: string | null;
    rootCertFingerprint: string | null;
  };
  canCreateFabric: boolean;
};

/**
 * Whether devices can be commissioned into the fabric (ATT-1464), for users who may commission but not read the fabric
 * status. Carries no fabric identifiers or fingerprints.
 */
export type FabricReadiness = 'not_connected' | 'unreachable' | 'no_fabric' | 'ready';

const UNKNOWN = { state: 'unknown', fabricId: null, rootCertFingerprint: null } as const;
const DEFAULT_LABEL = 'Attraccess';

/** The controller fabric: what the sidecar has, and creating it when an administrator asks. Nothing is recorded. */
@Injectable()
export class MatterFabricService {
  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterStorageService) private readonly storage: Pick<MatterStorageService, 'status'>,
    @Inject(MatterOperationGate) private readonly gate: MatterOperationGate,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
  ) {}

  private get connection() {
    return this.connectionService.connection;
  }

  private async read(): Promise<OperationResponse<'fabric.get'> | null> {
    if (this.connection.status().state !== 'connected') return null;
    try {
      return await this.connection.request('fabric.get');
    } catch {
      return null;
    }
  }

  async status(): Promise<FabricStatusView> {
    const connected = this.connection.status().state === 'connected';
    const fabric = await this.read();
    return {
      connected,
      storage: this.storage.status().state,
      fabric: (fabric ?? UNKNOWN) as FabricStatusView['fabric'],
      canCreateFabric: fabric?.state === 'uninitialized',
    };
  }

  async readiness(): Promise<{ state: FabricReadiness }> {
    if (this.connection.status().state !== 'connected') return { state: 'not_connected' };
    const fabric = await this.read();
    if (!fabric) return { state: 'unreachable' };
    return { state: fabric.state === 'initialized' ? 'ready' : 'no_fabric' };
  }

  async create(label: string | undefined, principal: PluginAuditPrincipal): Promise<FabricStatusView> {
    const release = this.gate.enter('fabric');
    try {
      if (this.connection.status().state !== 'connected') throw conflict('sidecar_unavailable', NOT_CONNECTED);
      let created: OperationResponse<'fabric.create'>;
      try {
        created = await this.connection.request('fabric.create', { body: { label: label ?? DEFAULT_LABEL } });
      } catch (error) {
        throw sidecarFailure(error);
      }
      this.changes.inventoryChanged();
      if (created.fabricId !== null) {
        await this.audit.record('matter.fabric_created', principal, {
          type: 'matter.fabric',
          fabricId: created.fabricId,
        });
      }
    } finally {
      release();
    }
    return this.status();
  }
}
