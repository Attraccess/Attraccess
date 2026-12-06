import {
  PLUGIN_AUDIT_SYSTEM_PRINCIPAL,
  type PluginAuditActor,
  type PluginAuditPrincipal,
  type PluginAuditReceipt,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { MatterChangeBus } from './change-bus';
import { MatterHistoryService } from './history.service';
import { MatterDeviceReadService } from './live.service';
import { auditSubjectId, nodeKey, snapshotOf, subjectRef, type AuditSubject, type Detail } from './subject';

export type AuditOutcome = 'attempted' | 'succeeded' | 'failed';

/**
 * Who an entry is attributed to, whether it is the plugin's own entry, and the operation ID its entries share (a
 * command's request and result).
 */
export type AuditActor = { principal: PluginAuditActor; system: boolean; operationId: string };

/**
 * A user principal, a prepared actor, or null for an entry the plugin records on its own. Pass the prepared actor on to
 * the steps of one operation, so their entries share its operation ID.
 */
export type AuditBy = PluginAuditPrincipal | AuditActor | null;

type NodeSubject = Extract<AuditSubject, { type: 'matter.node' }>;

/** The node a commissioning-session entry is about: the one it added, or the one already in the fabric. */
const sessionNodeId = (details: Record<string, Detail>): string | null => {
  const nodeId = details.nodeId ?? details.existingNodeId;
  return typeof nodeId === 'string' ? nodeId : null;
};

/**
 * Records the plugin's audit entries as self-contained snapshots. A missing or failing audit sink never fails the
 * operation. Telemetry and state changes the plugin only observed are never audited, except physical actuations and
 * security facts of the devices.
 */
@Injectable()
export class DeviceAuditService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterChangeBus) private readonly changes: MatterChangeBus,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'fabricId' | 'subject'>,
    @Inject(MatterHistoryService) private readonly history: Pick<MatterHistoryService, 'latestFabricId'>,
  ) {}

  actorFor(principal: PluginAuditPrincipal | null, operationId: string = randomUUID()): AuditActor {
    return principal
      ? { principal, system: false, operationId }
      : { principal: PLUGIN_AUDIT_SYSTEM_PRINCIPAL, system: true, operationId };
  }

  /** `by` as an actor: a prepared actor as it is, otherwise a new one with an operation ID of its own. */
  actorOf(by: AuditBy): AuditActor {
    return isActor(by) ? by : this.actorFor(by);
  }

  async record(
    action: string,
    by: AuditBy,
    subject: AuditSubject,
    details: Record<string, Detail> = {},
    outcome: AuditOutcome = 'succeeded',
  ): Promise<void> {
    const audit = this.context.audit;
    if (!audit) return;
    const actor = this.actorOf(by);
    const about = subject.type === 'matter.node' ? await this.withFabric(subject) : subject;
    try {
      // The host retries a busy database itself. Otherwise `unavailable` means auditing (or the domain) is switched off
      // or the host is shutting down, where a retry would only delay the action.
      const receipt: PluginAuditReceipt = await audit.record({
        action,
        operationId: actor.operationId,
        principal: actor.principal,
        outcome,
        subject: { type: about.type, id: auditSubjectId(subjectRef(about)) },
        details: { ...(await this.snapshot(about, details)), ...details },
      });
      if (receipt?.status !== 'recorded') {
        this.context.logger.debug?.(`The Matter audit entry ${action} was not recorded.`);
      }
    } catch {
      this.context.logger.warn?.(`Recording the Matter audit entry ${action} failed.`);
    }
    // A device's history is read from the audit log, so every entry about a device refreshes the open histories.
    if (about.type === 'matter.node') this.changes.historyChanged([nodeKey(about.fabricId, about.nodeId)]);
  }

  /**
   * The fabric now: the sidecar's, else the one the newest `fabric_created` entry names. Null only when neither can
   * tell. The same order as the history read uses, so an entry lands in the history that read finds.
   */
  private async fabricId(): Promise<string | null> {
    return (await this.reads.fabricId()) ?? (await this.history.latestFabricId().catch(() => null));
  }

  /** A node subject whose caller could not tell its fabric gets it here: without it no history would find the entry. */
  private async withFabric(subject: NodeSubject): Promise<NodeSubject> {
    return subject.fabricId ? subject : { ...subject, fabricId: await this.fabricId() };
  }

  /** The subject's snapshot; for a commissioning-session entry naming a node, that node's. */
  private async snapshot(subject: AuditSubject, details: Record<string, Detail>): Promise<Record<string, Detail>> {
    const nodeId = subject.type === 'matter.commissioning_session' ? sessionNodeId(details) : null;
    if (nodeId === null) return snapshotOf(subject);
    return snapshotOf(await this.withFabric(await this.reads.subject(nodeId)));
  }
}

const isActor = (value: AuditBy): value is AuditActor => value !== null && 'principal' in value;
