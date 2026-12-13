import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../../audit/recorder/audit-event';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import {
  FlowDocumentValidationDto,
  FlowRepairDto,
  FlowRepairPromptDto,
  FlowRepairPromptRequestDto,
  ValidateFlowDocumentDto,
} from '../dto/flow-repair.dto';
import { GLOBAL_FLOWS } from '../named-flows.service';
import { FlowDocumentValidatorService } from './flow-document-validator.service';
import { FlowRepairService } from './flow-repair.service';

/** Repairing global flows: stopped ones, and flow files that cannot be used as they are. */
@ApiTags('Global Flows')
@Controller('flows')
@Auth('resources.update')
@ApiResponse({ status: 403, description: 'Insufficient permissions to manage resources' })
export class GlobalFlowRepairController {
  constructor(
    private readonly repairs: FlowRepairService,
    private readonly validator: FlowDocumentValidatorService,
    private readonly visibility: ResourceListVisibilityService,
  ) {}

  @Post('validate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Check a flow file or a pasted flow for global flows',
    description: 'Saves nothing. Returns the canvas to show and save, and every problem that keeps it from working.',
    operationId: 'validateGlobalFlowDocument',
  })
  @ApiResponse({ status: 200, type: FlowDocumentValidationDto })
  validate(
    @Body() body: ValidateFlowDocumentDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<FlowDocumentValidationDto> {
    return this.validator.validate(body.document, {
      owner: GLOBAL_FLOWS,
      flowId: body.flowId,
      canSeeResource: (resourceId) => this.visibility.canSee(req.user, resourceId),
    });
  }

  @Post('repair-prompt')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Write a prompt that asks an AI to repair a global flow',
    description:
      'An English text with the flow, its problems, the node types and the available devices, without secrets. Attraccess sends it nowhere.',
    operationId: 'createGlobalFlowRepairPrompt',
  })
  @ApiResponse({ status: 200, type: FlowRepairPromptDto })
  async prompt(@Body() body: FlowRepairPromptRequestDto): Promise<FlowRepairPromptDto> {
    return { prompt: await this.repairs.prompt(GLOBAL_FLOWS, body) };
  }

  @Get(':flowId/repair')
  @ApiOperation({
    summary: 'Get what a global flow held when the update stopped it',
    operationId: 'getGlobalFlowRepair',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, type: FlowRepairDto })
  @ApiResponse({ status: 404, description: 'Flow not found, or not stopped' })
  get(@Param('flowId', ParseIntPipe) flowId: number): Promise<FlowRepairDto> {
    return this.repairs.get(GLOBAL_FLOWS, flowId);
  }

  @Delete(':flowId/repair')
  @ApiOperation({
    summary: 'Discard what a stopped global flow held and start empty',
    operationId: 'discardGlobalFlowRepair',
  })
  @ApiParam({ name: 'flowId', type: 'integer' })
  @ApiResponse({ status: 200, description: 'The flow is empty and no longer stopped' })
  @ApiResponse({ status: 404, description: 'Flow not found, or not stopped' })
  async discard(@Param('flowId', ParseIntPipe) flowId: number, @Req() req: AuthenticatedRequest): Promise<void> {
    await this.repairs.discard(GLOBAL_FLOWS, flowId, auditActorOf(req.user));
  }
}
