import { Body, Controller, Delete, Get, Param, ParseEnumPipe, ParseIntPipe, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthenticatedRequest, ResourceFlowVariableScope } from '@attraccess/plugins-backend-sdk';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';
import { FlowVariableDto, FlowVariableUpsertDto } from '../dto/flow-variable.dto';
import { ResourceListVisible } from '../../visibility/resource-list-visible.interceptor';
import { flowsOfResource, NamedFlowsService } from '../named-flows.service';
import { toFlowVariableDto } from './flow-variable.mapper';

/** The variables a resource flow sees: global ones, its resource's and its own. */
@ApiTags('Flow Variables')
@ResourceListVisible()
@Controller('resources/:resourceId/flows/:flowId/variables')
@Auth('resources.update')
@ApiParam({ name: 'resourceId', type: 'integer' })
@ApiParam({ name: 'flowId', type: 'integer' })
@ApiResponse({ status: 404, description: 'Resource not found, or the flow does not belong to it' })
export class ResourceFlowScopedVariablesController {
  constructor(
    private readonly service: ResourceFlowVariablesService,
    private readonly flows: NamedFlowsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List the variables of a resource flow',
    description: 'The global variables, those of the resource and those of this flow.',
    operationId: 'listResourceFlowVariables',
  })
  @ApiResponse({ status: 200, type: FlowVariableDto, isArray: true })
  async list(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<FlowVariableDto[]> {
    await this.flows.get(flowsOfResource(resourceId), flowId);
    const rows = await this.service.list({ resourceId, flowId });
    return rows.map((row) => toFlowVariableDto(this.service, row));
  }

  @Put(':scope/:key')
  @ApiOperation({ summary: 'Upsert a variable in a resource flow', operationId: 'upsertResourceFlowVariable' })
  @ApiParam({ name: 'scope', enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  @ApiParam({ name: 'key' })
  @ApiResponse({ status: 200 })
  async upsert(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('scope', new ParseEnumPipe(ResourceFlowVariableScope)) scope: ResourceFlowVariableScope,
    @Param('key') key: string,
    @Body() body: FlowVariableUpsertDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    const flow = await this.flows.get(flowsOfResource(resourceId), flowId);
    await this.service.set(
      scope,
      { resourceId, flowId },
      key,
      body.value,
      { resourceId, globalFlowId: null, flowId: null },
      { actor: auditActorOf(req.user), resourceId, flow: { id: flow.id, name: flow.name } },
    );
  }

  @Delete(':scope/:key')
  @ApiOperation({ summary: 'Delete a variable in a resource flow', operationId: 'deleteResourceFlowVariable' })
  @ApiParam({ name: 'scope', enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  @ApiParam({ name: 'key' })
  @ApiResponse({ status: 200 })
  async remove(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Param('scope', new ParseEnumPipe(ResourceFlowVariableScope)) scope: ResourceFlowVariableScope,
    @Param('key') key: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    const flow = await this.flows.get(flowsOfResource(resourceId), flowId);
    await this.service.delete(scope, { resourceId, flowId }, key, {
      actor: auditActorOf(req.user),
      resourceId,
      flow: { id: flow.id, name: flow.name },
    });
  }
}
