import { Auth, AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Controller, Get, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { OperationalAlertService } from './operational-alert.service';
import { SystemAlertDto } from './system-alert.dto';

@ApiTags('Notifications')
@Controller('system-alerts')
export class SystemAlertsController {
  constructor(private readonly alerts: OperationalAlertService) {}

  @Get()
  @Auth()
  @ApiOperation({
    summary: 'List the open system alerts the authenticated user can fix, for the alert banner',
    description:
      'An alert is listed to the active users holding its permission, or to administrators when nobody holds it. ' +
      'It disappears when the failure is over.',
    operationId: 'systemAlertsListOpen',
  })
  @ApiResponse({ status: 200, type: SystemAlertDto, isArray: true })
  async listOpen(@Req() req: AuthenticatedRequest): Promise<SystemAlertDto[]> {
    return this.alerts.listOpenForUser(req.user.id, req.user.locale);
  }
}
