import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import { ResourceListVisible } from '../../visibility/resource-list-visible.interceptor';
import {
  FlowDocumentValidationDto,
  FlowRepairDto,
  FlowRepairPromptDto,
  FlowRepairPromptRequestDto,
  ValidateFlowDocumentDto,
} from '../dto/flow-repair.dto';
import { flowsOfResource } from '../named-flows.service';
import { FlowDocumentValidatorService } from './flow-document-validator.service';
import { FlowRepairService } from './flow-repair.service';

/** Repairing the flows of one resource: stopped ones, and flow files that cannot be used as they are. */
@ApiTags('Resource Flows')
@ResourceListVisible()
@Controller('resources/:resourceId/flows')
@Auth('resources.update')
@ApiParam({ name: 'resourceId', type: 'integer' })
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
export class ResourceFlowRepairController {
  constructor(
    private readonly repairs: FlowRepairService,
    private readonly validator: FlowDocumentValidatorService,
  ) {}

  @Post('validate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Check a flow file or a pasted flow for a resource',
    description: 'Saves nothing. Returns the canvas to show and save, and every problem that keeps it from working.',
    operationId: 'validateResourceFlowDocument',
  })
  @ApiResponse({ status: 200, type: FlowDocumentValidationDto })
  validate(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() body: ValidateFlowDocumentDto,
  ): Promise<FlowDocumentValidationDto> {
    return this.validator.validate(body.document, {
      owner: flowsOfResource(resourceId),
      flowId: body.flowId,
      canSeeResource: async () => true,
    });
  }

  @Post('repair-prompt')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Write a prompt that asks an AI to repair a flow of a resource',
    description:
      'An English text with the flow, its problems, the node types and the available devices, without secrets. Attraccess sends it nowhere.',
    operationId: 'createResourceFlowRepairPrompt',
  })
  @ApiResponse({ status: 200, type: FlowRepairPromptDto })
  async prompt(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() body: FlowRepairPromptRequestDto,
  ): Promise<FlowRepairPromptDto> {
    return { prompt: await this.repairs.prompt(flowsOfResource(resourceId), body) };
  }

  @Get(':flowId/repair')
  @ApiOperation({
    summary: 'Get what a flow of a resource held when the update stopped it',
    operationId: 'getResourceFlowRepair',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: FlowRepairDto })
  @ApiResponse({ status: 404, description: 'Flow not found, or not stopped' })
  get(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
  ): Promise<FlowRepairDto> {
    return this.repairs.get(flowsOfResource(resourceId), flowId);
  }

  @Delete(':flowId/repair')
  @ApiOperation({
    summary: 'Discard what a stopped flow of a resource held and start empty',
    operationId: 'discardResourceFlowRepair',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, description: 'The flow is empty and no longer stopped' })
  @ApiResponse({ status: 404, description: 'Flow not found, or not stopped' })
  async discard(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Param('flowId', ParseIntPipe) flowId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.repairs.discard(flowsOfResource(resourceId), flowId, auditActorOf(req.user));
  }
}
