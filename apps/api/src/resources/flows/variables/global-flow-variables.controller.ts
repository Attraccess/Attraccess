import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest, ResourceFlowVariableScope } from '@attraccess/plugins-backend-sdk';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';
import { FlowVariableDto, FlowVariableUpsertDto } from '../dto/flow-variable.dto';
import { GLOBAL_FLOWS, NamedFlowsService } from '../named-flows.service';
import { toFlowVariableDto } from './flow-variable.mapper';

/** A global flow has no resource of its own, so it has no resource-scoped variables. */
function rejectResourceScope(scope: ResourceFlowVariableScope): void {
  if (scope === ResourceFlowVariableScope.RESOURCE) {
    throw new BadRequestException('Global flows have no resource variables: use the global or the flow scope');
  }
}

/** The variables a global flow sees: global ones and its own. */
@ApiTags('Flow Variables')
@Controller('flows/:flowId/variables')
@Auth('resources.update')
@ApiParam({ name: 'flowId', type: 'integer' })
@ApiResponse({ status: 404, description: 'Global flow not found' })
export class GlobalFlowVariablesController {
  constructor(
    private readonly service: ResourceFlowVariablesService,
    private readonly flows: NamedFlowsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List the variables of a global flow',
    description: 'The global variables and those of this flow.',
    operationId: 'listGlobalFlowVariables',
  })
  @ApiResponse({ status: 200, type: FlowVariableDto, isArray: true })
  async list(@Param('flowId', ParseIntPipe) flowId: number): Promise<FlowVariableDto[]> {
    await this.flows.get(GLOBAL_FLOWS, flowId);
    const rows = await this.service.list({ resourceId: null, flowId });
    return rows.map((row) => toFlowVariableDto(this.service, row));
  }

  @Put(':scope/:key')
  @ApiOperation({ summary: 'Upsert a variable in a global flow', operationId: 'upsertGlobalFlowVariable' })
  @ApiParam({ name: 'scope', enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  @ApiParam({ name: 'key' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'Resource scope is not available in global flows' })
  async upsert(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('scope', new ParseEnumPipe(ResourceFlowVariableScope)) scope: ResourceFlowVariableScope,
    @Param('key') key: string,
    @Body() body: FlowVariableUpsertDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    rejectResourceScope(scope);
    const flow = await this.flows.get(GLOBAL_FLOWS, flowId);
    await this.service.set(
      scope,
      { resourceId: null, flowId },
      key,
      body.value,
      { resourceId: null, globalFlowId: null, flowId: null },
      { actor: auditActorOf(req.user), resourceId: null, flow: { id: flow.id, name: flow.name } },
    );
  }

  @Delete(':scope/:key')
  @ApiOperation({ summary: 'Delete a variable in a global flow', operationId: 'deleteGlobalFlowVariable' })
  @ApiParam({ name: 'scope', enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  @ApiParam({ name: 'key' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'Resource scope is not available in global flows' })
  async remove(
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('scope', new ParseEnumPipe(ResourceFlowVariableScope)) scope: ResourceFlowVariableScope,
    @Param('key') key: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    rejectResourceScope(scope);
    const flow = await this.flows.get(GLOBAL_FLOWS, flowId);
    await this.service.delete(scope, { resourceId: null, flowId }, key, {
      actor: auditActorOf(req.user),
      resourceId: null,
      flow: { id: flow.id, name: flow.name },
    });
  }
}
