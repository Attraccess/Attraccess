/** The controller's Settings card: software, connection and the root password. */
import { Auth, type AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, Header, Inject, Param, ParseIntPipe, Post, Req } from '@nestjs/common';
import { WagoAccessService } from '../access/access';
import { wagoAuditPrincipal } from '../audit/index';
import { WagoChangeService } from '../changes/service';
import { WAGO_PERMISSION } from '../permissions';

@NotAnMcpTool('Credential flow and runtime lifecycle: connection changes, root passwords and runtime updates of PLCs')
@Controller('wago')
@Auth(WAGO_PERMISSION)
export class WagoManagementController {
  constructor(
    @Inject(WagoChangeService) private readonly changes: WagoChangeService,
    @Inject(WagoAccessService) private readonly access: WagoAccessService,
  ) {}

  @Get('controllers/:id/management')
  management(@Param('id', ParseIntPipe) id: number) {
    return this.changes.management(id);
  }

  @Post('controllers/:id/software/retry')
  retry(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    return this.changes.retry(id, wagoAuditPrincipal(request));
  }

  // No DTO class: the connection change refuses unknown keys.
  @Post('controllers/:id/connection')
  connection(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.changes.changeConnection(id, body, wagoAuditPrincipal(request));
  }

  @Post('controllers/:id/root-password')
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  rootPassword(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    return this.access.rootPassword(id, wagoAuditPrincipal(request));
  }
}
