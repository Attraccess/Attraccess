import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { principalOf } from '../connection/controller';
import { validationMessages } from '../connection/validation';
import { endpointIdParamSchema, nodeIdParamSchema } from '../devices/schemas';
import { MATTER_OPERATIONS } from '../permissions';
import type { EndpointStateView } from '../../shared/devices';
import type { CommandOutcomeView, CommandRefusalReason } from '../../shared/profiles';
import { MatterCommandService } from './command.service';
import { EndpointReadError, MatterEndpointReadService, type ReadFailureReason } from './read.service';
import { CommandRefusedError } from './refusal';

/** Typed profile commands only: `strictObject` refuses raw cluster or command IDs. */
export const commandBodySchema = z.strictObject({
  commandId: z.uuid(),
  profileKey: z.string().min(1).max(64),
  command: z.string().min(1).max(64),
  args: z.record(z.string(), z.unknown()).optional(),
  confirm: z.boolean().optional(),
});

const REFUSAL_STATUS: Record<CommandRefusalReason, number> = {
  permission_denied: 403,
  command_id_conflict: 409,
  unknown_device: 404,
  unknown_endpoint: 404,
  unknown_command: 404,
  invalid_arguments: 400,
  unsupported_feature: 422,
  device_unreachable: 409,
  device_faulted: 409,
  device_stale: 409,
  sidecar_unavailable: 503,
  sidecar_incompatible: 503,
  confirmation_required: 409,
  pin_required: 409,
  command_in_flight: 409,
  state_unknown: 409,
};

const READ_STATUS: Record<ReadFailureReason, number> = {
  read_in_flight: 409,
  sidecar_unavailable: 503,
  sidecar_incompatible: 503,
  device_unreachable: 409,
  timeout: 504,
};

/** `{ result: 'refused', reason }`, with `code` for the UI to translate. */
function refused(error: unknown): never {
  const status =
    error instanceof CommandRefusedError
      ? REFUSAL_STATUS[error.reason]
      : error instanceof EndpointReadError
        ? READ_STATUS[error.reason]
        : null;
  if (status === null) throw error;
  const { reason, message } = error as CommandRefusedError | EndpointReadError;
  throw new HttpException({ result: 'refused', reason, code: reason, message }, status);
}

function parse<S extends z.ZodType>(schema: S, value: unknown, where: string): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException(validationMessages(parsed.error, where));
  return parsed.data;
}

/** Like `parse`, but a malformed command answers as a refusal: a malformed ID names no device or endpoint. */
function parseRefusing<S extends z.ZodType>(
  schema: S,
  value: unknown,
  where: string,
  reason: 'unknown_device' | 'unknown_endpoint' | 'invalid_arguments',
): z.infer<S> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const message = validationMessages(parsed.error, where).join(' ');
  throw new HttpException({ result: 'refused', reason, code: reason, message }, REFUSAL_STATUS[reason]);
}

/** Direct commands and safe reads. The command service itself knows nothing of HTTP. */
@Controller('matter')
export class MatterCommandsController {
  constructor(
    @Inject(MatterCommandService) private readonly commands: MatterCommandService,
    @Inject(MatterEndpointReadService) private readonly reads: MatterEndpointReadService,
  ) {}

  /** Answers once the sidecar did; the confirmation is read with `GET /matter/commands/:commandId`. */
  @Auth(...MATTER_OPERATIONS.directCommand)
  @Post('nodes/:nodeId/endpoints/:endpointId/commands')
  @HttpCode(200)
  async execute(
    @Param('nodeId') node: string,
    @Param('endpointId') endpoint: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest,
    @Headers('x-correlation-id') correlationId?: string,
  ): Promise<CommandOutcomeView> {
    const nodeId = parseRefusing(nodeIdParamSchema, node, 'nodeId', 'unknown_device');
    const endpointId = parseRefusing(endpointIdParamSchema, endpoint, 'endpointId', 'unknown_endpoint');
    const input = parseRefusing(commandBodySchema, body, 'body', 'invalid_arguments');
    try {
      return await this.commands.execute({
        commandId: input.commandId,
        nodeId,
        endpointId,
        profileKey: input.profileKey,
        profileCommandId: input.command,
        args: input.args,
        confirmed: input.confirm === true,
        actor: principalOf(request),
        origin: 'direct',
        correlationId,
      });
    } catch (error) {
      return refused(error);
    }
  }

  @Auth(...MATTER_OPERATIONS.commandStatus)
  @Get('commands/:commandId')
  get(@Param('commandId') commandId: string): CommandOutcomeView {
    const command = this.commands.get(parse(z.uuid(), commandId, 'commandId'));
    if (!command) throw new NotFoundException('Unknown Matter command.');
    return command;
  }

  @Auth(...MATTER_OPERATIONS.endpointRead)
  @Post('nodes/:nodeId/endpoints/:endpointId/read')
  @HttpCode(200)
  async read(@Param('nodeId') node: string, @Param('endpointId') endpoint: string): Promise<EndpointStateView> {
    const nodeId = parseRefusing(nodeIdParamSchema, node, 'nodeId', 'unknown_device');
    const endpointId = parseRefusing(endpointIdParamSchema, endpoint, 'endpointId', 'unknown_endpoint');
    try {
      return await this.reads.read(nodeId, endpointId);
    } catch (error) {
      return refused(error);
    }
  }
}
