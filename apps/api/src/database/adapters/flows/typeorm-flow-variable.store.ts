import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, FindOptionsWhere, In, IsNull } from 'typeorm';
import { ResourceFlowVariable } from '@attraccess/database-entities';
import {
  ResourceFlowVariableScope,
  type FlowVariableRecord,
  type ResourceFlowVariableValueType,
} from '@attraccess/application-models';
import type {
  FlowVariableKey,
  FlowVariableOwner,
  FlowVariableStore,
} from '../../../resources/flows/flow-variable-store.port';
import { toVariableRecord } from './flow-mappers';

/** Advisory lock namespace (first key) of flow variable writes. */
const FLOW_VARIABLE_LOCK = 584_303;

/** The rows of one scope and owner; the ids a scope does not use must be NULL (`= NULL` matches nothing). */
function where(scope: ResourceFlowVariableScope, owner: FlowVariableOwner): FindOptionsWhere<ResourceFlowVariable> {
  return {
    scope,
    resourceId: scope === ResourceFlowVariableScope.RESOURCE ? (owner.resourceId ?? IsNull()) : IsNull(),
    flowId: scope === ResourceFlowVariableScope.FLOW ? (owner.flowId ?? IsNull()) : IsNull(),
  };
}

const SCOPE_ORDER = [
  ResourceFlowVariableScope.GLOBAL,
  ResourceFlowVariableScope.RESOURCE,
  ResourceFlowVariableScope.FLOW,
];

@Injectable()
export class TypeOrmFlowVariableStore implements FlowVariableStore {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private get repository() {
    return this.dataSource.getRepository(ResourceFlowVariable);
  }

  async find({ scope, key, ...owner }: FlowVariableKey): Promise<FlowVariableRecord | null> {
    const row = await this.repository.findOne({ where: { ...where(scope, owner), key } });
    return row ? toVariableRecord(row) : null;
  }

  async findMany(
    scope: ResourceFlowVariableScope,
    owner: FlowVariableOwner,
    keys: string[],
  ): Promise<FlowVariableRecord[]> {
    const rows = await this.repository.find({ where: { ...where(scope, owner), key: In(keys) } });
    return rows.map(toVariableRecord);
  }

  private visibleWhere(owner: FlowVariableOwner) {
    return [
      where(ResourceFlowVariableScope.GLOBAL, owner),
      ...(owner.resourceId == null ? [] : [where(ResourceFlowVariableScope.RESOURCE, owner)]),
      ...(owner.flowId == null ? [] : [where(ResourceFlowVariableScope.FLOW, owner)]),
    ];
  }

  async findVisibleTo(owner: FlowVariableOwner): Promise<FlowVariableRecord[]> {
    const rows = await this.repository.find({ where: this.visibleWhere(owner) });
    return rows.map(toVariableRecord);
  }

  async list(owner: FlowVariableOwner): Promise<FlowVariableRecord[]> {
    const rows = await this.repository.find({ where: this.visibleWhere(owner), order: { key: 'ASC' } });
    return rows.map(toVariableRecord).sort((a, b) => SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope));
  }

  async save(
    { scope, key, ...owner }: FlowVariableKey,
    serializedValue: string,
    valueType: ResourceFlowVariableValueType,
    existing: FlowVariableRecord | null,
  ): Promise<FlowVariableRecord> {
    // Concurrent first writes of one variable queue on an advisory lock, so the later one updates the row the
    // earlier one created instead of failing on the unique index.
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [
        FLOW_VARIABLE_LOCK,
        `${scope}:${owner.resourceId ?? ''}:${owner.flowId ?? ''}:${key}`,
      ]);
      const repository = manager.getRepository(ResourceFlowVariable);
      const current = existing ?? (await repository.findOne({ where: { ...where(scope, owner), key } }));
      const row = await repository.save({
        ...(current ?? {}),
        scope,
        resourceId: scope === ResourceFlowVariableScope.RESOURCE ? owner.resourceId : null,
        flowId: scope === ResourceFlowVariableScope.FLOW ? owner.flowId : null,
        key,
        value: serializedValue,
        valueType,
      });
      return toVariableRecord(row as ResourceFlowVariable);
    });
  }

  async delete({ scope, key, ...owner }: FlowVariableKey): Promise<boolean> {
    const result = await this.repository.delete({ ...where(scope, owner), key });
    return Boolean(result.affected);
  }
}
