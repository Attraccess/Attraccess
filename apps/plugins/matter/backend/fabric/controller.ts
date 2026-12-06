import { Auth, type AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { principalOf } from '../connection/controller';
import { validationMessages } from '../connection/validation';
import { MATTER_OPERATIONS } from '../permissions';
import { MatterFabricService, type FabricStatusView } from './fabric.service';
import { createFabricSchema } from './schemas';

/** Admin REST API for the controller fabric: its status and its creation. */
@Controller('matter')
export class MatterFabricController {
  constructor(@Inject(MatterFabricService) private readonly fabric: MatterFabricService) {}

  @Auth(...MATTER_OPERATIONS.fabricStatus)
  @Get('fabric')
  status(): Promise<FabricStatusView> {
    return this.fabric.status();
  }

  @Auth(...MATTER_OPERATIONS.fabricCreate)
  @Post('fabric/create')
  @HttpCode(200)
  @NotAnMcpTool('Key material: creates the fabric')
  create(@Body() body: unknown, @Req() request: AuthenticatedRequest): Promise<FabricStatusView> {
    const parsed = createFabricSchema.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException(validationMessages(parsed.error));
    return this.fabric.create(parsed.data.label, principalOf(request));
  }
}
