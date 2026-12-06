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
import { ResourceListVisible } from '../../visibility/resource-list-visible.interceptor';
import { toFlowVariableDto } from './flow-variable.mapper';

/** A flow variable belongs to a flow, so it is read and written through that flow's own routes. */
function rejectFlowScope(scope: ResourceFlowVariableScope): void {
  if (scope === ResourceFlowVariableScope.FLOW) {
    throw new BadRequestException(
      'Flow variables belong to a flow: use resources/:resourceId/flows/:flowId/variables for them',
    );
  }
}

/**
 * The resource-level variables: global ones and those of one resource. Variables of a flow have their own routes
 * under the flow.
 */
@ApiTags('Flow Variables')
@ResourceListVisible()
@Controller('resources/:resourceId/flow-variables')
@Auth('resources.update')
export class ResourceFlowVariablesController {
  constructor(private readonly service: ResourceFlowVariablesService) {}

  @Get()
  @ApiOperation({
    summary: 'List the global and resource flow variables of a resource',
    operationId: 'listFlowVariables',
  })
  @ApiResponse({ status: 200, type: FlowVariableDto, isArray: true })
  async list(@Param('resourceId', ParseIntPipe) resourceId: number): Promise<FlowVariableDto[]> {
    const rows = await this.service.list({ resourceId, flowId: null });
    return rows.map((row) => toFlowVariableDto(this.service, row));
  }

  @Put(':scope/:key')
  @ApiOperation({
    summary: 'Upsert a global or resource flow variable',
    operationId: 'upsertFlowVariable',
  })
  @ApiParam({ name: 'scope', enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  @ApiParam({ name: 'key' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'Flow variables are set through their flow' })
  async upsert(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('scope', new ParseEnumPipe(ResourceFlowVariableScope)) scope: ResourceFlowVariableScope,
    @Param('key') key: string,
    @Body() body: FlowVariableUpsertDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    rejectFlowScope(scope);
    await this.service.set(
      scope,
      { resourceId, flowId: null },
      key,
      body.value,
      { resourceId, globalFlowId: null, flowId: null },
      { actor: auditActorOf(req.user), resourceId, flow: null },
    );
  }

  @Delete(':scope/:key')
  @ApiOperation({ summary: 'Delete a global or resource flow variable', operationId: 'deleteFlowVariable' })
  @ApiParam({ name: 'scope', enum: ResourceFlowVariableScope, enumName: 'ResourceFlowVariableScope' })
  @ApiParam({ name: 'key' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'Flow variables are deleted through their flow' })
  async remove(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('scope', new ParseEnumPipe(ResourceFlowVariableScope)) scope: ResourceFlowVariableScope,
    @Param('key') key: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    rejectFlowScope(scope);
    await this.service.delete(scope, { resourceId, flowId: null }, key, {
      actor: auditActorOf(req.user),
      resourceId,
      flow: null,
    });
  }
}
