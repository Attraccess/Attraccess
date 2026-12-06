import type { PluginAuditPrincipal, PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { DeviceAuditService, type AuditOutcome } from '../devices/audit.service';
import { MatterChangeBus } from '../devices/change-bus';
import type { MatterCommand } from '../devices/entities';
import { compact, type Detail } from '../devices/history-entries';
import type { CommandNotice } from './ledger';

type Entry = { details: Record<string, Detail>; nodeRef: string };

/**
 * The audit entries of commands, all `matter.command_outcome`: the request with the user as actor (the system for a
 * flow), then the result and a late report as the system with the requester as a detail. One entry per request and
 * outcome, kept by the ledger key. Refusals are never audited.
 */
@Injectable()
export class MatterCommandAuditService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceAuditService) private readonly audit: DeviceAuditService,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
  ) {}

  /** Never throws: the command is stored and must be sent (and so leave `requested`) whatever the audit does. */
  async requested(command: MatterCommand, actor: PluginAuditPrincipal | null): Promise<void> {
    try {
      await this.record(command, `outcome:${command.requestId}:requested`, 'requested', 'attempted', actor);
    } catch {
      this.context.logger.warn?.('A Matter command request could not be audited.');
    }
  }

  /** Records what committed transactions settled. Never throws: auditing never fails a command. */
  async announce(notices: readonly CommandNotice[]): Promise<void> {
    for (const { requestId, kind } of notices) {
      try {
        const command = await matterStorage(this.context).tables.commands.get(requestId);
        if (!command?.result) continue;
        const outcome = command.result;
        const succeeded = outcome === 'confirmed' ? 'succeeded' : 'failed';
        if (kind === 'result') {
          await this.record(command, `outcome:${requestId}:${outcome}`, outcome, succeeded, null);
          continue;
        }
        const matches = command.lateReportValue === command.requestedValue;
        await this.record(command, `outcome:${requestId}:late:${matches}`, outcome, succeeded, null, {
          lateReport: true,
          lateReportAt: command.lateReportAt ?? '',
          matchesRequested: matches,
        });
      } catch {
        this.context.logger.warn?.('A Matter command outcome could not be audited.');
      }
    }
  }

  private async record(
    command: MatterCommand,
    key: string,
    outcome: string,
    auditOutcome: AuditOutcome,
    actor: PluginAuditPrincipal | null,
    extra: Record<string, Detail> = {},
  ): Promise<void> {
    const entry = await this.claim(command, key, outcome, extra);
    if (!entry) return;
    await this.audit.record(
      'matter.command_outcome',
      // One operation per command: the request, its result and a late report group together in the audit log.
      this.audit.actorFor(actor, command.requestId),
      { type: 'matter.node', ref: entry.nodeRef },
      entry.details,
      auditOutcome,
    );
    this.bus.historyChanged([entry.nodeRef]);
  }

  /** Takes the ledger key and gathers the details, or null when the entry exists or its device is gone. */
  private claim(
    command: MatterCommand,
    key: string,
    outcome: string,
    extra: Record<string, Detail>,
  ): Promise<Entry | null> {
    const receivedAt = new Date().toISOString();
    return matterStorage(this.context).transaction(async (tables) => {
      const endpoint = await tables.endpoints.get(command.endpointRef);
      const node = endpoint ? await tables.nodes.get(endpoint.nodeRef) : null;
      if (!endpoint || !node || (await tables.dedupKeys.get(key))) return null;
      await tables.dedupKeys.insert({ key, kind: 'outcome', nodeRef: node.id, createdAt: receivedAt });
      const fabric = await tables.fabrics.get(node.fabricRef);
      const details = compact({
        nodeRef: node.id,
        endpointRef: endpoint.id,
        fabricId: fabric?.fabricId,
        nodeId: node.nodeId,
        endpointId: endpoint.endpointId,
        category: 'security',
        origin: 'attraccess_command',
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
        requestedBy: command.requestedBy,
        receivedAt,
        ...extra,
      });
      return { details, nodeRef: node.id };
    });
  }
}
