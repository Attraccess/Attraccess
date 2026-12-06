import type { AuditEntry, AuditOutcome } from '@attraccess/application-models';
import {
  isPluginAuditSystemPrincipal,
  PLUGIN_AUDIT_QUERY_MAX_LIMIT,
  PluginAuditEntry,
  PluginAuditEvent,
  PluginAuditHostProvider,
  PluginAuditPage,
  PluginAuditPrincipal,
  PluginAuditQuery,
  PluginAuditReceipt,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { getRegisteredPluginAuditDomains } from '../plugin-system/audit/audit-registry';
import type { PluginHostAuditQuery } from '../plugin-system/runtime/audit-context';
import { SettingsStoreService } from '../settings/settings-store.service';
import { readAuditSettings } from './audit.config';
import { AuditService } from './audit.service';
import { auditCutoff } from './persistence/audit-storage';
import { projectPluginAuditEvent } from './policies/plugins';
import {
  AUDIT_RECORDER,
  AuditActor,
  AuditRecorder,
  PluginAuditDomainName,
  SYSTEM_AUDIT_ACTOR,
} from './recorder/audit-event';

/**
 * Host side of the plugin SDK's audit context. Maps a plugin event onto the audit envelope and records it through
 * the same recorder as core code. The plugin's own event shape is checked first (closed keys, a domain the
 * recording plugin owns); an event that fails it reaches the recorder without a domain and is dropped as invalid,
 * counted under the `unknown` domain as before.
 */
@Injectable()
export class PluginAuditHost implements PluginAuditHostProvider {
  constructor(
    @Inject(AUDIT_RECORDER) private readonly recorder: AuditRecorder,
    // Optional so a host wired with a recorder only (tests, tools) still records; its reads are then unavailable.
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly settings?: SettingsStoreService,
  ) {}

  /**
   * Reads the entries of the calling plugin's own domains, newest first, within the retention period. A filter that
   * names a domain, action or subject type the plugin does not own matches nothing; core entries and other plugins'
   * entries are never returned. Entries recorded under the plugin's legacy ids (before its id followed its name) are
   * its own too: the audit log is never rewritten.
   */
  async query(query: PluginHostAuditQuery): Promise<PluginAuditPage> {
    const empty: PluginAuditPage = { status: 'ok', items: [], nextCursor: null };
    const owned = new Set(
      getRegisteredPluginAuditDomains()
        .filter((domain) => domain.pluginId === query.pluginId)
        .map((domain) => domain.domain),
    );
    const filter = scopedFilter(query, owned);
    if (!filter) return empty;
    const pluginIds = new Set([query.pluginId, ...(query.legacyPluginIds ?? [])]);
    const idFilter = pluginIds.size === 1 ? { pluginId: query.pluginId } : { pluginIds: [...pluginIds] };
    const { audit, settings } = this;
    if (!audit || !settings) return { status: 'unavailable' };
    try {
      return await audit.read(async (reader) => {
        const config = await readAuditSettings(settings);
        const { entries, hasMore } = await reader.findEntries(
          { ...filter, notBefore: auditCutoff(config.retention_days), ...idFilter },
          filter.limit,
        );
        // The store filters already; this keeps a store that ignores a filter from leaking another plugin's entries.
        const items = entries
          .filter((entry) => entry.pluginId !== null && pluginIds.has(entry.pluginId) && owned.has(entry.domain))
          .map(toPluginEntry);
        const last = entries.at(-1);
        return { status: 'ok', items, nextCursor: hasMore && last ? String(last.id) : null };
      });
    } catch {
      return { status: 'unavailable' };
    }
  }

  async record(event: PluginAuditEvent & { pluginId: string }): Promise<PluginAuditReceipt> {
    const projected = projectPluginAuditEvent(event);
    const principal = event?.principal;
    // A malformed principal (for example a system principal with extra fields) fails the projection, so the
    // recorder drops the event as invalid whichever actor it carries.
    const actor: AuditActor = isPluginAuditSystemPrincipal(principal)
      ? SYSTEM_AUDIT_ACTOR
      : userActor(principal as PluginAuditPrincipal | undefined);
    return this.recorder.record({
      domain: (projected?.domain ?? '') as PluginAuditDomainName,
      action: event?.action,
      operationId: event?.operationId,
      actor,
      outcome: event?.outcome,
      subject: event?.subject,
      details: event?.details as Record<string, string | number | boolean | null>,
    });
  }
}

function userActor(principal: PluginAuditPrincipal | undefined): AuditActor {
  return {
    id: principal?.userId,
    authenticationMethod: principal?.authenticationMethod,
    ...(principal?.apiTokenId === undefined ? {} : { apiTokenId: principal.apiTokenId }),
  };
}

const DEFAULT_QUERY_LIMIT = 50;

type ScopedFilter = {
  domain?: string;
  action?: string;
  eventPrefix?: string;
  outcome?: AuditOutcome;
  subjectType?: string;
  subjectId?: number;
  from?: Date;
  to?: Date;
  beforeId?: number;
  limit: number;
};

const ownedName = (name: string, owned: ReadonlySet<string>) =>
  [...owned].some((domain) => name.startsWith(`${domain}.`));

/** The store filter for a plugin query, or null when the query cannot match any entry of the plugin. */
function scopedFilter(query: PluginAuditQuery, owned: ReadonlySet<string>): ScopedFilter | null {
  if (owned.size === 0) return null;
  if (query.domain !== undefined && !owned.has(query.domain)) return null;
  if (query.action !== undefined && !ownedName(query.action, owned)) return null;
  if (query.actionPrefix !== undefined && !ownedName(query.actionPrefix, owned)) return null;
  if (query.subject !== undefined && !ownedName(query.subject.type, owned)) return null;
  let beforeId: number | undefined;
  if (query.cursor !== undefined) {
    beforeId = Number(query.cursor);
    if (!Number.isSafeInteger(beforeId) || beforeId < 1) return null;
  }
  const limit = Math.min(PLUGIN_AUDIT_QUERY_MAX_LIMIT, Math.max(1, Math.trunc(query.limit ?? DEFAULT_QUERY_LIMIT)));
  return {
    domain: query.domain,
    action: query.action,
    eventPrefix: query.actionPrefix,
    outcome: query.outcome,
    subjectType: query.subject?.type,
    subjectId: query.subject?.id,
    from: query.from,
    to: query.to,
    beforeId,
    limit,
  };
}

function toPluginEntry(entry: AuditEntry): PluginAuditEntry {
  return {
    id: String(entry.id),
    at: entry.at,
    domain: entry.domain,
    action: entry.action,
    operationId: entry.operationId,
    outcome: entry.outcome,
    actor: entry.actorId === null ? { kind: 'system' } : { kind: 'user', userId: entry.actorId },
    subject: { type: entry.subjectType, id: entry.subjectId },
    details: { ...entry.details },
  };
}
