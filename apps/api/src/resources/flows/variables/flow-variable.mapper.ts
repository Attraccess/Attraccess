import type { FlowVariableRecord } from '@attraccess/application-models';
import type { FlowVariableDto } from '../dto/flow-variable.dto';
import type { ResourceFlowVariablesService } from './resource-flow-variables.service';

export function toFlowVariableDto(service: ResourceFlowVariablesService, row: FlowVariableRecord): FlowVariableDto {
  return {
    id: row.id,
    scope: row.scope,
    resourceId: row.resourceId,
    flowId: row.flowId,
    key: row.key,
    value: service.parseValue(row),
    valueType: row.valueType,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
