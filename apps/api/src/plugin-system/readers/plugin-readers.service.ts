import type {
  PluginReaderRecord,
  PluginReaderRecordChanges,
  ReleaseDenialReason,
  ResourceType,
} from '@attraccess/application-models';
import {
  PLUGIN_READER_LIMITS,
  PluginReader,
  PluginReaderCapabilities,
  PluginReaderError,
  PluginReaderResourceOption,
  PluginReaderResourceType,
  PluginReaderTapFailureReason,
  PluginReaderTapResult,
} from '@attraccess/plugins-backend-sdk';
import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ResourceDataChangedEvent } from '../../resources/events/resource-data-changed.event';
import { AUDIT_RECORDER, AuditDetails, AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../../audit/recorder/audit-event';
import { ResourceIntroductionRequiredException } from '../../exceptions/resource.introduction.required.exception';
import { ResourceUsageImpossibleMaintenanceInProgressException } from '../../exceptions/resource.maintenance.inUse.exception';
import { ResourceNotFoundException } from '../../exceptions/resource.notFound.exception';
import { ResourceUnhealthyException } from '../../exceptions/resource.unhealthy.exception';
import { ExternalEffectFailureError } from '../../resources/flows/errors/external-effect-failure.error';
import { FlowExecutionError } from '../../resources/flows/errors/flow-execution.error';
import {
  ReaderAction,
  ReaderCapabilities,
  allowedReaderActions,
  canAssign,
} from '../../resources/reader-capabilities/reader-capabilities';
import { ReleaseDecisionService } from '../../resources/release-decisions/release-decision.service';
import { ResourceUsageService } from '../../resources/usage/sessions/resource-usage.service';
import { PluginCardAuthentication, PluginCardAuthentications } from './plugin-card-authentications';
import { PLUGIN_READER_STORE, type PluginReaderStore } from './plugin-reader-store.port';

/** Validated input of a register or update; the context checks the plugin's arguments. */
export interface PluginReaderChanges {
  name?: string;
  capabilities?: PluginReaderCapabilities;
}

type TapRefusal = Extract<PluginReaderTapResult, { ok: false }>;

const refusal = (reason: PluginReaderTapFailureReason): TapRefusal => ({ ok: false, reason });

const coreCapabilities = (capabilities: PluginReaderCapabilities): ReaderCapabilities => ({
  resourceTypes: capabilities.resourceTypes as ResourceType[],
  actions: capabilities.actions as ReaderAction[],
});

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

const sameCapabilities = (stored: PluginReaderRecord['capabilities'], next: PluginReaderCapabilities): boolean =>
  sameList(stored.resourceTypes, next.resourceTypes) && sameList(stored.actions, next.actions);

function toReader(row: PluginReaderRecord): PluginReader {
  return {
    deviceId: row.deviceId,
    name: row.name,
    capabilities: {
      resourceTypes: [...row.capabilities.resourceTypes],
      actions: [...row.capabilities.actions],
    } as PluginReaderCapabilities,
    resourceId: row.resourceId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Why the door action refused the card owner, or null for a host failure. The gate's exception types decide,
 * never their messages; any other refusal of the action means the resource changed since the reader's check.
 * Flows run only once the action is stored, so their errors mean "recorded, but a flow failed" (`FLOW_FAILED`).
 */
function gateRefusal(error: unknown): PluginReaderTapFailureReason | null {
  if (error instanceof FlowExecutionError || error instanceof ExternalEffectFailureError) return 'FLOW_FAILED';
  if (error instanceof ResourceUsageImpossibleMaintenanceInProgressException) return 'MAINTENANCE';
  if (error instanceof ResourceUnhealthyException) return 'MAINTENANCE';
  if (error instanceof ResourceIntroductionRequiredException) return 'ACCESS_DENIED';
  if (error instanceof ResourceNotFoundException) return 'NO_RESOURCE';
  if (error instanceof BadRequestException) return 'ACTION_NOT_ALLOWED';
  return null;
}

/**
 * Host side of `context.readers`: the plugin's readers, their assignment, and taps. A tap runs the same door
 * action as an Attractap reader (`ResourceUsageService.openDoor`), so maintenance, permission, usage record,
 * events and flows are the core's. Every tap with a known reader is audited; a handle is never logged.
 */
@Injectable()
export class PluginReadersService {
  private readonly logger = new Logger(PluginReadersService.name);
  /** Readers with a tap running, by plugin and device id. */
  private readonly tapping = new Set<string>();
  /** Serializes the writes, so the reader limit and the upsert hold under concurrent calls. */
  private writes: Promise<unknown> = Promise.resolve();

  constructor(
    @Inject(PLUGIN_READER_STORE) private readonly store: PluginReaderStore,
    private readonly moduleRef: ModuleRef,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly authentications: PluginCardAuthentications,
    @Optional() private readonly decisions?: ReleaseDecisionService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  /** A refusal before the door action; the action counts its own refusals. */
  private async countRefusal(resourceId: number, userId: number | null, reason: ReleaseDenialReason): Promise<void> {
    await this.decisions?.denied({ resourceId, userId, origin: 'plugin_reader' }, reason);
  }

  /** A card nobody knows, held to a plugin reader that serves a resource, is a refused release. Never rejects. */
  async countUnknownCard(pluginId: string, deviceId: string): Promise<void> {
    try {
      const reader = await this.findReader(pluginId, deviceId);
      if (reader?.resourceId != null) await this.countRefusal(reader.resourceId, null, 'unknown_card');
    } catch (error) {
      this.logger.warn(`Could not count an unknown card of plugin ${pluginId}: ${(error as Error).message}`);
    }
  }

  private findReader(pluginId: string, deviceId: string): Promise<PluginReaderRecord | null> {
    return this.store.find(pluginId, deviceId);
  }

  /** Every write goes through here; one that calls `changed` (it changed a stored row) announces it. */
  private serialize<T>(work: (changed: () => void) => Promise<T>): Promise<T> {
    let didChange = false;
    const step = () => work(() => (didChange = true));
    const run = this.writes.then(step, step);
    this.writes = run.then(
      () => didChange && this.events?.emit(ResourceDataChangedEvent.EVENT_NAME, new ResourceDataChangedEvent(null)),
      () => undefined,
    );
    return run;
  }

  private async requireReader(pluginId: string, deviceId: string): Promise<PluginReaderRecord> {
    const reader = await this.findReader(pluginId, deviceId);
    if (!reader) throw new PluginReaderError('READER_NOT_FOUND', `No reader with device id ${deviceId}`);
    return reader;
  }

  async register(pluginId: string, deviceId: string, changes: Required<PluginReaderChanges>): Promise<PluginReader> {
    return this.serialize(async (changed) => {
      const existing = await this.findReader(pluginId, deviceId);
      if (existing) return this.applyChanges(existing, changes, changed);
      if ((await this.store.count(pluginId)) >= PLUGIN_READER_LIMITS.maxReaders) {
        throw new PluginReaderError(
          'LIMIT_REACHED',
          `A plugin can register at most ${PLUGIN_READER_LIMITS.maxReaders} readers`,
        );
      }
      const created = await this.store.create({ pluginId, deviceId, ...changes });
      changed();
      return toReader(created);
    });
  }

  async update(pluginId: string, deviceId: string, changes: PluginReaderChanges): Promise<PluginReader> {
    return this.serialize(async (changed) =>
      this.applyChanges(await this.requireReader(pluginId, deviceId), changes, changed),
    );
  }

  /**
   * Narrowed capabilities that no longer allow the assigned resource unassign it. Only what differs is stored: a
   * reader registered again unchanged (every plugin start) writes nothing.
   */
  private async applyChanges(
    reader: PluginReaderRecord,
    changes: PluginReaderChanges,
    changed: () => void,
  ): Promise<PluginReader> {
    const patch: PluginReaderRecordChanges = {};
    if (changes.name !== undefined && changes.name !== reader.name) patch.name = changes.name;
    if (changes.capabilities !== undefined) {
      if (!sameCapabilities(reader.capabilities, changes.capabilities)) patch.capabilities = changes.capabilities;
      if (reader.resourceId !== null) {
        const resource = await this.store.findResource(reader.resourceId);
        if (!resource || !canAssign(coreCapabilities(changes.capabilities), resource)) patch.resourceId = null;
      }
    }
    if (Object.keys(patch).length === 0) return toReader(reader);
    const updated = await this.store.update(reader.id, patch);
    changed();
    return toReader(updated);
  }

  async remove(pluginId: string, deviceId: string): Promise<void> {
    await this.serialize(async (changed) => {
      if (!(await this.findReader(pluginId, deviceId))) return;
      await this.store.delete(pluginId, deviceId);
      changed();
    });
  }

  async get(pluginId: string, deviceId: string): Promise<PluginReader | null> {
    const reader = await this.findReader(pluginId, deviceId);
    return reader ? toReader(reader) : null;
  }

  async list(pluginId: string): Promise<PluginReader[]> {
    return (await this.store.list(pluginId)).map(toReader);
  }

  async assignResource(pluginId: string, deviceId: string, resourceId: number): Promise<PluginReader> {
    return this.serialize(async (changed) => {
      const reader = await this.requireReader(pluginId, deviceId);
      const resource = await this.store.findResource(resourceId);
      if (!resource) throw new PluginReaderError('RESOURCE_NOT_FOUND', `No resource with id ${resourceId}`);
      if (!canAssign(coreCapabilities(reader.capabilities as PluginReaderCapabilities), resource)) {
        throw new PluginReaderError(
          'RESOURCE_NOT_ALLOWED',
          `The reader's capabilities do not allow resource ${resourceId}`,
        );
      }
      if (reader.resourceId === resourceId) return toReader(reader);
      const updated = await this.store.update(reader.id, { resourceId });
      changed();
      return toReader(updated);
    });
  }

  async unassignResource(pluginId: string, deviceId: string): Promise<PluginReader> {
    return this.serialize(async (changed) => {
      const reader = await this.requireReader(pluginId, deviceId);
      if (reader.resourceId === null) return toReader(reader);
      const updated = await this.store.update(reader.id, { resourceId: null });
      changed();
      return toReader(updated);
    });
  }

  async listAssignableResources(capabilities: PluginReaderCapabilities): Promise<PluginReaderResourceOption[]> {
    const core = coreCapabilities(capabilities);
    const resources = await this.store.listResources(core.resourceTypes);
    return resources
      .filter((resource) => canAssign(core, resource))
      .map(({ id, name, type }) => ({ id, name, type: type as PluginReaderResourceType }));
  }

  /** Uninstall: the plugin's readers and their assignments go. Disabling keeps them. */
  async deleteAllForPlugin(pluginId: string): Promise<void> {
    await this.serialize(async (changed) => {
      if ((await this.store.count(pluginId)) === 0) return;
      await this.store.deleteAllOfPlugin(pluginId);
      changed();
    });
  }

  /** Consumes the handle first, so it is spent on every outcome. */
  async tap(pluginId: string, deviceId: string, handle: string): Promise<PluginReaderTapResult> {
    const consumed = this.authentications.consume(handle);
    const card = consumed?.pluginId === pluginId && consumed.device === deviceId ? consumed : null;
    const key = `${pluginId}\u0000${deviceId}`;
    let reason: PluginReaderTapFailureReason;
    if (!card) reason = 'AUTHENTICATION_INVALID';
    else if (this.authentications.isExpired(card)) reason = 'AUTHENTICATION_EXPIRED';
    else if (this.tapping.has(key)) reason = 'BUSY';
    else {
      this.tapping.add(key);
      try {
        return await this.runTap(pluginId, deviceId, card);
      } finally {
        this.tapping.delete(key);
      }
    }
    const reader = await this.findReader(pluginId, deviceId);
    // An invalid handle is no tap: nobody asked to be let in. BUSY means the reader still handles another tap (usually
    // a double tap), which counts its own attempt.
    if (card && reason !== 'BUSY' && reader?.resourceId != null) {
      await this.countRefusal(reader.resourceId, card.userId, 'other');
    }
    return this.finishTap(pluginId, reader, card, refusal(reason));
  }

  private async runTap(
    pluginId: string,
    deviceId: string,
    card: PluginCardAuthentication,
  ): Promise<PluginReaderTapResult> {
    const reader = await this.findReader(pluginId, deviceId);
    const refuse = (reason: PluginReaderTapFailureReason) => this.finishTap(pluginId, reader, card, refusal(reason));
    if (!reader) return refuse('READER_NOT_FOUND');
    const resource = reader.resourceId === null ? null : await this.store.findResource(reader.resourceId);
    if (!resource) return refuse('NO_RESOURCE');
    const [action] = allowedReaderActions(coreCapabilities(reader.capabilities as PluginReaderCapabilities), resource);
    const notPermitted = async (reason: PluginReaderTapFailureReason) => {
      await this.countRefusal(resource.id, card.userId, 'not_permitted');
      return refuse(reason);
    };
    if (action !== 'open') return notPermitted('ACTION_NOT_ALLOWED');
    // A deleted user is not found (soft delete); a disabled one may not act.
    const user = await this.store.findCardOwner(card.userId);
    if (!user || user.isDisabled) return notPermitted('ACCESS_DENIED');
    // The card may have been deactivated or removed since it was authenticated.
    if (!(await this.store.isActiveCardOf(card.cardId, user.id))) return notPermitted('ACCESS_DENIED');
    try {
      await this.moduleRef
        .get(ResourceUsageService, { strict: false })
        .openDoor(resource.id, { id: user.id, username: user.username }, 'plugin_reader');
    } catch (error) {
      const reason = gateRefusal(error);
      if (!reason) throw error;
      return refuse(reason);
    }
    return this.finishTap(pluginId, reader, card, { ok: true, action, resourceId: resource.id, userId: user.id });
  }

  /** Audits the tap and returns its result. A tap on an unknown reader has no subject to audit. */
  private async finishTap(
    pluginId: string,
    reader: PluginReaderRecord | null,
    card: PluginCardAuthentication | null,
    result: PluginReaderTapResult,
  ): Promise<PluginReaderTapResult> {
    if (!reader) {
      this.logger.warn(`Plugin ${pluginId} tapped a reader it has not registered`);
      return result;
    }
    const reason = 'reason' in result ? result.reason : null;
    const details: AuditDetails = {
      pluginId,
      deviceId: reader.deviceId,
      subjectLabel: reader.name,
      // A failed flow did not undo the stored action.
      result: reason === null || reason === 'FLOW_FAILED' ? 'accepted' : 'refused',
    };
    const resourceId = result.ok ? result.resourceId : reader.resourceId;
    if (resourceId !== null) details.resourceId = resourceId;
    if (card) {
      details.cardId = card.cardId;
      details.userId = card.userId;
    }
    if (reason) details.reasonCode = reason;
    try {
      await this.audit.record({
        domain: 'attractap',
        action: 'attractap.plugin_reader.tapped',
        actor: SYSTEM_AUDIT_ACTOR,
        subject: { type: 'attractap.plugin-reader', id: reader.id },
        details,
      });
    } catch (error) {
      this.logger.warn(`Auditing a tap on plugin reader ${reader.id} failed: ${(error as Error).message}`);
    }
    return result;
  }
}
