import type { PluginAuditPrincipal } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { FLOW_REF_PATTERN } from '../connection/audit';
import { DeviceAuditService, type AuditOutcome } from '../devices/audit.service';
import { ORIGIN_LABELS } from '../devices/labels';
import { compact, type Detail } from '../devices/subject';
import type { CommandNotice } from './ledger';
import { matchesRequest, type CommandRecord } from './registry';

const FLOW_REF = new RegExp(`^${FLOW_REF_PATTERN}$`);

/** A flow run or node ID the audit policy accepts; another shape is left out rather than losing the entry. */
const flowRef = (id: string | undefined) => (id !== undefined && FLOW_REF.test(id) ? id : undefined);

/**
 * The audit entries of commands, all `matter.command_outcome`: the request with the user as actor (the system for a
 * flow), then the result and a late report as the system with the requester as a detail. Refusals are never audited.
 */
@Injectable()
export class MatterCommandAuditService {
  constructor(@Inject(DeviceAuditService) private readonly audit: DeviceAuditService) {}

  requested(command: CommandRecord, actor: PluginAuditPrincipal | null): Promise<void> {
    return this.record(command, 'requested', 'attempted', actor);
  }

  /** Records what a step of the state machine settled. Never throws: auditing never fails a command. */
  async announce(notices: readonly CommandNotice[]): Promise<void> {
    for (const { command, kind } of notices) {
      if (!command.result) continue;
      const succeeded = command.result === 'confirmed' ? 'succeeded' : 'failed';
      const late: Record<string, Detail> =
        kind === 'late' && command.lateReport
          ? {
              lateReport: true,
              lateReportAt: command.lateReport.at,
              matchesRequested: matchesRequest(command, command.lateReport.value),
            }
          : {};
      await this.record(command, command.result, succeeded, null, late);
    }
  }

  private async record(
    command: CommandRecord,
    outcome: string,
    auditOutcome: AuditOutcome,
    actor: PluginAuditPrincipal | null,
    extra: Record<string, Detail> = {},
  ): Promise<void> {
    const { fabricId, nodeId, endpointId, device } = command;
    await this.audit.record(
      'matter.command_outcome',
      // One operation per command: the request, its result and a late report group together in the audit log.
      this.audit.actorFor(actor, command.requestId),
      { type: 'matter.node', fabricId, nodeId, endpointId, device },
      compact({
        category: 'security',
        origin: 'attraccess_command',
        originLabel: ORIGIN_LABELS.attraccess_command,
        observation: 'live',
        requestId: command.requestId,
        correlationId: command.correlationId,
        outcome,
        reason: command.reason,
        failure: command.failureCode,
        clusterId: command.clusterId,
        commandId: command.commandId,
        profile: command.profileKey,
        command: command.profileCommandId,
        confirmed: command.confirmed,
        commandOrigin: command.origin,
        flowRunId: flowRef(command.flow?.runId),
        flowNodeId: flowRef(command.flow?.nodeId),
        requestedBy: command.requestedBy,
        receivedAt: new Date().toISOString(),
        ...extra,
      }),
      auditOutcome,
    );
  }
}
