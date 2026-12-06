import { SHARE_WINDOW_MIN_SEC } from '@attraccess/matter-contract';
import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { DeviceAuditService } from '../devices/audit.service';
import { factsOf, MatterDeviceReadService } from '../devices/live.service';
import type { AuditSubject } from '../devices/subject';
import { conflict, forbidden, sidecarFailure } from '../fabric/errors';
import { failureReason, INSECURE_SHARING_CODE } from './errors';
import { MatterOperationGate } from './operation-gate';
import type { ShareInput } from './schemas';

export type ShareResult = { manualCode: string; qrCode: string; expiresAt: string };

/** Opening and closing a window talks to the device: longer than the client's default deadline. */
const DEVICE_TIMEOUT_MS = 30_000;

/**
 * Shares a commissioned node with another controller by opening a commissioning window on the device. The codes are
 * returned once, in the response: they are never stored, logged, audited or put into an event.
 */
@Injectable()
export class MatterNodeSharingService implements OnModuleDestroy {
  /** Windows this plugin opened and the timers that audit their expiry. Holds no code. */
  private readonly windows = new Map<string, NodeJS.Timeout>();

  constructor(
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node'>,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterOperationGate) private readonly gate: MatterOperationGate,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.windows.values()) clearTimeout(timer);
    this.windows.clear();
  }

  private async subjectOf(nodeId: string): Promise<AuditSubject> {
    const live = await this.reads.node(nodeId);
    return { type: 'matter.node', fabricId: live.fabricId, nodeId, device: factsOf(live.node) };
  }

  /** A sidecar call; its contract errors become our own wording. */
  private async call<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (error) {
      if (error instanceof SidecarClientError) throw this.failure(error);
      throw error;
    }
  }

  async open(nodeId: string, input: ShareInput, principal: PluginAuditPrincipal): Promise<ShareResult> {
    const release = this.gate.enter('sharing');
    try {
      // The answer carries the sharing codes: never over plain HTTP from another machine.
      if (this.connectionService.connection.status().insecureTransport) {
        throw forbidden('insecure_transport', INSECURE_SHARING_CODE);
      }
      const subject = await this.subjectOf(nodeId);
      // Without a choice the sidecar opens the shortest window.
      const timeoutSec = input.timeoutSec ?? SHARE_WINDOW_MIN_SEC;
      const window = await this.call(() =>
        this.connectionService.connection.request('nodes.share.open', {
          params: { nodeId },
          body: input.timeoutSec === undefined ? {} : { timeoutSec: input.timeoutSec },
          timeoutMs: DEVICE_TIMEOUT_MS,
        }),
      );
      this.track(nodeId, subject, window.expiresAt);
      await this.audit.record('matter.node_shared', principal, subject, { category: 'security', timeoutSec });
      return { manualCode: window.manualCode, qrCode: window.qrCode, expiresAt: window.expiresAt };
    } finally {
      release();
    }
  }

  async revoke(nodeId: string, principal: PluginAuditPrincipal): Promise<{ closed: boolean }> {
    const release = this.gate.enter('sharing');
    try {
      const subject = await this.subjectOf(nodeId);
      const { closed } = await this.call(() =>
        this.connectionService.connection.request('nodes.share.revoke', {
          params: { nodeId },
          body: {},
          timeoutMs: DEVICE_TIMEOUT_MS,
        }),
      );
      clearTimeout(this.windows.get(nodeId));
      this.windows.delete(nodeId);
      await this.audit.record('matter.node_share_revoked', principal, subject, { category: 'security', closed });
      return { closed };
    } finally {
      release();
    }
  }

  private failure(error: SidecarClientError) {
    if (error.code === 'insecure_transport') return forbidden('insecure_transport', INSECURE_SHARING_CODE);
    if (failureReason(error) === 'device_unreachable') {
      return conflict('device_unreachable', 'The device could not be reached. Nothing was changed.');
    }
    if (failureReason(error) === 'timeout') {
      return conflict(
        'timeout',
        'The device did not answer in time. The window may or may not be open; close it to be sure.',
      );
    }
    return sidecarFailure(error);
  }

  /** Audits the end of the window by itself, as the system. */
  private track(nodeId: string, subject: AuditSubject, expiresAt: string): void {
    clearTimeout(this.windows.get(nodeId));
    const timer = setTimeout(
      () => {
        this.windows.delete(nodeId);
        void this.audit.record('matter.node_share_expired', null, subject, { category: 'security' });
      },
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    );
    timer.unref();
    this.windows.set(nodeId, timer);
  }
}
