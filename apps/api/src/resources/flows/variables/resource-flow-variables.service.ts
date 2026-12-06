import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  FlowVariableRecord,
  ResourceFlowVariableScope,
  ResourceFlowVariableValueType,
} from '@attraccess/application-models';
import { FLOW_VARIABLE_STORE, FlowVariableOwner, FlowVariableStore } from '../flow-variable-store.port';
import { AUDIT_RECORDER, AuditActor, AuditRecorder } from '../../../audit/recorder/audit-event';
import { fitAuditTexts } from '../../../audit/policies/projection';
import { REDACTED, isSecretKey, redactFlowData } from '../flow-audit';
import { ResourceFlowVariableChangedEvent } from '../events/flow-variable-changed.event';

function classifyValueType(value: unknown): ResourceFlowVariableValueType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean' || t === 'object') return t;
  return 'string';
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Who changed a variable. A change a user makes in the editor has none. */
export interface VariableChangeSource {
  /** The resource the run acted on. */
  resourceId: number | null;
  /** The global flow whose node made the change; null for a resource flow (its "self" is its resource). */
  globalFlowId: number | null;
  /** The flow whose node made the change, of any kind. */
  flowId: number | null;
}

/** A user's change of a variable: who made it, and which flow's editor it was made in. */
export interface VariableAuditContext {
  actor: AuditActor;
  /** The resource whose editor was used; null in a global flow's editor. */
  resourceId: number | null;
  /** The flow whose editor was used; null for the resource-level routes. */
  flow: { id: number; name: string } | null;
}

const NO_OWNER: FlowVariableOwner = { resourceId: null, flowId: null };

@Injectable()
export class ResourceFlowVariablesService {
  private readonly logger = new Logger(ResourceFlowVariablesService.name);

  constructor(
    @Inject(FLOW_VARIABLE_STORE) private readonly store: FlowVariableStore,
    private readonly eventEmitter: EventEmitter2,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Keeps only the id the scope uses, so a global variable never carries an owner. */
  private ownerOf(scope: ResourceFlowVariableScope, owner: FlowVariableOwner): FlowVariableOwner {
    switch (scope) {
      case ResourceFlowVariableScope.GLOBAL:
        return NO_OWNER;
      case ResourceFlowVariableScope.RESOURCE:
        return { resourceId: owner.resourceId, flowId: null };
      case ResourceFlowVariableScope.FLOW:
        return { resourceId: null, flowId: owner.flowId };
    }
  }

  async get(scope: ResourceFlowVariableScope, owner: FlowVariableOwner, key: string): Promise<unknown> {
    const row = await this.store.find({ scope, ...this.ownerOf(scope, owner), key });
    return row ? this.deserialize(row) : undefined;
  }

  async getMany(
    scope: ResourceFlowVariableScope,
    owner: FlowVariableOwner,
    keys: string[],
  ): Promise<Record<string, unknown>> {
    if (keys.length === 0) return {};
    const rows = await this.store.findMany(scope, this.ownerOf(scope, owner), keys);
    return Object.fromEntries(rows.map((r) => [r.key, this.deserialize(r)]));
  }

  /** The three scopes a node sees: its flow's, its run's resource's and the global ones. They never mix. */
  async getAll(owner: FlowVariableOwner): Promise<{
    flow: Record<string, unknown>;
    resource: Record<string, unknown>;
    global: Record<string, unknown>;
  }> {
    const rows = await this.store.findVisibleTo(owner);
    const out = {
      flow: {} as Record<string, unknown>,
      resource: {} as Record<string, unknown>,
      global: {} as Record<string, unknown>,
    };
    for (const r of rows) {
      out[r.scope][r.key] = this.deserialize(r);
    }
    return out;
  }

  async set(
    scope: ResourceFlowVariableScope,
    owner: FlowVariableOwner,
    key: string,
    value: unknown,
    source: VariableChangeSource,
    audit?: VariableAuditContext,
  ): Promise<void> {
    const ownerIds = this.ownerOf(scope, owner);
    const existing = await this.store.find({ scope, ...ownerIds, key });
    const previousValue = existing ? this.deserialize(existing) : undefined;

    if (existing && deepEqual(previousValue, value)) {
      return;
    }

    const serialized = JSON.stringify(value);
    const row = await this.store.save({ scope, ...ownerIds, key }, serialized, classifyValueType(value), existing);

    this.eventEmitter.emit(
      ResourceFlowVariableChangedEvent.EVENT_NAME,
      new ResourceFlowVariableChangedEvent(
        scope,
        ownerIds.resourceId,
        key,
        previousValue,
        value,
        row.updatedAt ?? new Date(),
        source.resourceId,
        source.globalFlowId,
        ownerIds.flowId,
        source.flowId,
      ),
    );

    if (audit) {
      await this.recordVariable('flow_variable.set', audit, scope, key, row.valueType, {
        'before.value': existing ? previousValue : undefined,
        'after.value': value,
      });
    }
  }

  /** Records a user's change of a variable, about the resource or (in a global flow's editor) the flow. */
  private async recordVariable(
    action: 'flow_variable.set' | 'flow_variable.deleted',
    { actor, resourceId, flow }: VariableAuditContext,
    scope: ResourceFlowVariableScope,
    key: string,
    valueType: ResourceFlowVariableValueType,
    values: Record<'before.value' | 'after.value', unknown>,
  ): Promise<void> {
    const secret = isSecretKey(key);
    const serialized = Object.fromEntries(
      Object.entries(values)
        .filter(([, value]) => value !== undefined)
        .map(([field, value]) => [field, secret ? REDACTED : (JSON.stringify(redactFlowData(value)) ?? '')]),
    );
    await this.audit.record({
      domain: 'resource',
      action,
      actor,
      subject:
        resourceId !== null || !flow ? { type: 'resource', id: resourceId as number } : { type: 'flow', id: flow.id },
      details: {
        scope,
        valueType,
        ...(flow ? { flowId: flow.id } : {}),
        ...fitAuditTexts(
          { key, ...(flow ? { flowName: flow.name } : {}), ...serialized },
          { scope, valueType, ...(flow ? { flowId: flow.id } : {}) },
        ),
      },
    });
  }

  async delete(
    scope: ResourceFlowVariableScope,
    owner: FlowVariableOwner,
    key: string,
    audit?: VariableAuditContext,
  ): Promise<void> {
    const ownerIds = this.ownerOf(scope, owner);
    const existing = audit ? await this.store.find({ scope, ...ownerIds, key }) : null;
    const deleted = await this.store.delete({ scope, ...ownerIds, key });
    if (audit && existing && deleted) {
      await this.recordVariable('flow_variable.deleted', audit, scope, key, existing.valueType, {
        'before.value': this.deserialize(existing),
        'after.value': undefined,
      });
    }
  }

  /** Global variables, the resource's and the flow's (each when its owner is given). */
  async list(owner: FlowVariableOwner): Promise<FlowVariableRecord[]> {
    return this.store.list(owner);
  }

  parseValue(row: FlowVariableRecord): unknown {
    return this.deserialize(row);
  }

  private deserialize(row: FlowVariableRecord): unknown {
    try {
      return JSON.parse(row.value);
    } catch {
      this.logger.warn(`Variable ${row.scope}:${row.resourceId ?? row.flowId ?? ''}:${row.key} stored as raw string`);
      return row.value;
    }
  }
}
