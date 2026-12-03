import { PLUGIN_AUDIT_QUERY_MAX_LIMIT, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { MATTER_AUDIT_DOMAIN } from '../connection/audit';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { auditSubjectId } from './audit.service';

export type HistoryEntryView = {
  id: string;
  at: string;
  action: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  category: string;
  origin: string | null;
  observation: string | null;
  /** When the device stamped it; null for devices without a clock (then `at` is when the plugin learned of it). */
  deviceTimestamp: string | null;
  endpointRef: string | null;
  details: Record<string, string | number | boolean | null>;
};

/** `unavailable`: the audit store cannot be read now. Never shown as an empty history. */
export type HistoryPage =
  { status: 'ok'; items: HistoryEntryView[]; nextCursor: string | null } | { status: 'unavailable' };

export const DEFAULT_HISTORY_LIMIT = 25;

/**
 * A node's Actuation History, read back from the `matter` audit domain through the host's audit read API. The audit
 * log is the only store: the plugin keeps no copy, so retention and immutability are the audit log's.
 */
@Injectable()
export class MatterHistoryService {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  async page(nodeRef: string, cursor?: string, limit = DEFAULT_HISTORY_LIMIT): Promise<HistoryPage> {
    const query = this.context.audit?.query;
    if (!query) return { status: 'unavailable' };
    const page = await query.call(this.context.audit, {
      domain: MATTER_AUDIT_DOMAIN.domain,
      subject: { type: 'matter.node', id: auditSubjectId(nodeRef) },
      cursor,
      limit: Math.min(Math.max(limit, 1), PLUGIN_AUDIT_QUERY_MAX_LIMIT),
    });
    if (page.status !== 'ok') return { status: 'unavailable' };
    const items = page.items
      // The subject ID is derived from the UUID; the full UUID in the details rules out a collision. Lifecycle
      // entries (claimed, archived, ...) belong to the audit log, not to the Actuation History.
      .filter((entry) => entry.details.nodeRef === nodeRef && typeof entry.details.category === 'string')
      .map((entry): HistoryEntryView => ({
        id: entry.id,
        at: entry.at.toISOString(),
        action: entry.action,
        outcome: entry.outcome,
        category: entry.details.category as string,
        origin: stringOrNull(entry.details.origin),
        observation: stringOrNull(entry.details.observation),
        deviceTimestamp: stringOrNull(entry.details.deviceTimestamp),
        endpointRef: stringOrNull(entry.details.endpointRef),
        details: { ...entry.details },
      }));
    return { status: 'ok', items, nextCursor: page.nextCursor };
  }
}

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
