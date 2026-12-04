import {
  PLUGIN_AUDIT_QUERY_MAX_LIMIT,
  type PluginAuditEntry,
  type PluginContext,
} from '@attraccess/plugins-backend-sdk';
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
/** Reads of the audit log for one page; bounds a page over a long run of lifecycle entries. */
export const MAX_HISTORY_READS = 5;

/**
 * A node's Actuation History, read back from the `matter` audit domain through the host's audit read API. The audit
 * log is the only store: the plugin keeps no copy, so retention and immutability are the audit log's.
 */
@Injectable()
export class MatterHistoryService {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  /**
   * One page of up to `limit` entries. The node's subject also holds lifecycle entries, which are filtered out after
   * the read, so this reads on until the page is full or the log ends. Each read asks only for the entries still
   * missing, so the host's cursor never skips one; after {@link MAX_HISTORY_READS} reads a page may be short.
   */
  async page(nodeRef: string, cursor?: string, limit = DEFAULT_HISTORY_LIMIT): Promise<HistoryPage> {
    const query = this.context.audit?.query;
    if (!query) return { status: 'unavailable' };
    const wanted = Math.min(Math.max(limit, 1), PLUGIN_AUDIT_QUERY_MAX_LIMIT);
    const items: HistoryEntryView[] = [];
    let next = cursor;
    for (let read = 0; read < MAX_HISTORY_READS && items.length < wanted; read += 1) {
      const page = await query.call(this.context.audit, {
        domain: MATTER_AUDIT_DOMAIN.domain,
        subject: { type: 'matter.node', id: auditSubjectId(nodeRef) },
        cursor: next,
        limit: wanted - items.length,
      });
      if (page.status !== 'ok') return { status: 'unavailable' };
      items.push(...page.items.filter((entry) => isHistoryEntry(entry, nodeRef)).map(toView));
      next = page.nextCursor ?? undefined;
      if (!next) break;
    }
    return { status: 'ok', items, nextCursor: next ?? null };
  }
}

/**
 * The subject ID is derived from the UUID; the full UUID in the details rules out a collision. Lifecycle entries
 * (claimed, archived, ...) carry no category: they belong to the audit log, not to the Actuation History, except
 * commissioning and removal.
 */
const isHistoryEntry = (entry: PluginAuditEntry, nodeRef: string): boolean =>
  entry.details.nodeRef === nodeRef &&
  (typeof entry.details.category === 'string' || LIFECYCLE_HISTORY_ACTIONS.has(entry.action));

/** Lifecycle entries that are also security history: the node joined Attraccess's fabric or was removed from it. */
const LIFECYCLE_HISTORY_ACTIONS: ReadonlySet<string> = new Set([
  'matter.node_commissioned',
  'matter.node_removed_from_fabric',
  'matter.node_force_removed_from_fabric',
]);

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
  endpointRef: stringOrNull(entry.details.endpointRef),
  details: Object.fromEntries(Object.entries(entry.details).filter(([key]) => !HIDDEN_DETAILS.has(key))),
});

const stringOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
