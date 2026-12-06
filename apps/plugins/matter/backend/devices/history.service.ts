import {
  PLUGIN_AUDIT_QUERY_MAX_LIMIT,
  type PluginAuditEntry,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { HistoryEntryView, HistoryPageView } from '../../shared/devices';
import { MATTER_AUDIT_DOMAIN } from '../connection/audit';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { auditSubjectId, nodeKey } from './subject';

/** `unavailable`: the audit store cannot be read now. Never shown as an empty history. */
export type HistoryPage = HistoryPageView | { status: 'unavailable' };

export const DEFAULT_HISTORY_LIMIT = 25;
/** Reads of the audit log for one page. */
export const MAX_HISTORY_READS = 5;

/**
 * A node's history, read from the `matter` audit domain through the host's audit read API. The audit log is the only
 * store, so a history stays after the device left the fabric, and retention and immutability are the audit log's.
 */
@Injectable()
export class MatterHistoryService {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  /** The fabric of the newest `fabric_created` entry: for when the sidecar cannot say which fabric it has. */
  async latestFabricId(): Promise<string | null> {
    const query = this.context.audit?.query;
    if (!query) return null;
    const page = await query.call(this.context.audit, { action: 'matter.fabric_created', limit: 1 });
    const fabricId = page.status === 'ok' ? page.items[0]?.details.fabricId : null;
    return typeof fabricId === 'string' ? fabricId : null;
  }

  async page(fabricId: string, nodeId: string, cursor?: string, limit = DEFAULT_HISTORY_LIMIT): Promise<HistoryPage> {
    const query = this.context.audit?.query;
    if (!query) return { status: 'unavailable' };
    const wanted = Math.min(Math.max(limit, 1), PLUGIN_AUDIT_QUERY_MAX_LIMIT);
    const items: HistoryEntryView[] = [];
    let next = cursor;
    // Each read asks only for the entries still missing, so the host's cursor never skips one.
    for (let read = 0; read < MAX_HISTORY_READS && items.length < wanted; read += 1) {
      const page = await query.call(this.context.audit, {
        domain: MATTER_AUDIT_DOMAIN.domain,
        subject: { type: 'matter.node', id: auditSubjectId(nodeKey(fabricId, nodeId)) },
        cursor: next,
        limit: wanted - items.length,
      });
      if (page.status !== 'ok') return { status: 'unavailable' };
      // The subject ID is a hash; the node and fabric in the details rule out a collision.
      items.push(
        ...page.items
          .filter((entry) => entry.details.nodeId === nodeId && entry.details.fabricId === fabricId)
          .map(toView),
      );
      next = page.nextCursor ?? undefined;
      if (!next) break;
    }
    return { status: 'ok', items, nextCursor: next ?? null };
  }
}

/** Details the history shows. `requestedBy` stays in the audit log, behind its own permission. */
const HIDDEN_DETAILS: ReadonlySet<string> = new Set(['requestedBy']);

const toView = (entry: PluginAuditEntry): HistoryEntryView => ({
  id: entry.id,
  at: entry.at.toISOString(),
  action: entry.action,
  outcome: entry.outcome,
  category: typeof entry.details.category === 'string' ? entry.details.category : 'security',
  origin: stringOrNull(entry.details.origin),
  observation: stringOrNull(entry.details.observation),
  deviceTimestamp: stringOrNull(entry.details.deviceTimestamp),
  endpointId: typeof entry.details.endpointId === 'number' ? entry.details.endpointId : null,
  details: Object.fromEntries(Object.entries(entry.details).filter(([key]) => !HIDDEN_DETAILS.has(key))),
});

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
