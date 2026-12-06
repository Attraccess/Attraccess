import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Auth, AuthAny, AuthenticatedRequest, type SystemPermission } from '@attraccess/plugins-backend-sdk';
import { LicenseModuleType } from '../license/license.service';
import { RequiresLicense } from '../license/require-license.decorator';
import { ResourcesService } from '../resources/resources.service';
import { AttractapService } from './attractap.service';
import { isPaired } from './reader-pairing';
import { ReaderUiAlertsService } from '../plugin-system/reader-ui/reader-ui-alerts.service';
import { ReaderUiSettingsService } from '../plugin-system/reader-ui/reader-ui-settings.service';
import {
  ReaderReaderUiSettingsDto,
  ReaderUiAlertDto,
  ReaderUiContributionStatusDto,
  ResourceReaderUiSettingsDto,
} from './dtos/reader-ui-settings.dto';
import { UiSlotService } from './websockets/handlers/ui/ui-slot.service';
import { ResourceListVisible } from '../resources/visibility/resource-list-visible.interceptor';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../license/license-refused.exception';

/**
 * Who may clear an alert. Plugin alerts reset the plugin globally (plugin managers); reader alerts belong to the
 * reader editor (resources.update). A time zone conflict is a reader's alert that shows on the plugins page too.
 */
const CLEAR_PERMISSIONS: Record<string, SystemPermission[]> = {
  'breaker-open': ['system.plugins.manage'],
  'load-failure': ['system.plugins.manage'],
  'crash-loop': ['resources.update'],
  'time-zone-conflict': ['resources.update', 'system.plugins.manage'],
};

/** Admin side of the reader UI: settings, contribution status and alerts (ATT-1187 phase A). */
@ApiTags('Attractap')
@ResourceListVisible()
@Controller()
@RequiresLicense(LicenseModuleType.ATTRACTAP)
export class ReaderUiAdminController {
  constructor(
    private readonly settings: ReaderUiSettingsService,
    private readonly alerts: ReaderUiAlertsService,
    private readonly slots: UiSlotService,
    private readonly resources: ResourcesService,
    private readonly readers: AttractapService,
  ) {}

  private async requireResource(resourceId: number): Promise<void> {
    // Throws ResourceNotFoundException (404) for an unknown id.
    await this.resources.getResourceById(resourceId);
  }

  private async requireReader(readerId: number): Promise<void> {
    // A reader that is not paired yet is not visible outside the pairing session.
    if (!isPaired(await this.readers.findReaderById(readerId)))
      throw new NotFoundException(`Reader ${readerId} not found`);
  }

  @Get('resources/:resourceId/reader-ui-settings')
  @Auth('resources.update')
  @ApiOperation({ summary: 'Reader UI settings of a resource', operationId: 'getResourceReaderUiSettings' })
  @ApiResponse({ status: 200, type: ResourceReaderUiSettingsDto })
  async getResourceSettings(
    @Param('resourceId', ParseIntPipe) resourceId: number,
  ): Promise<ResourceReaderUiSettingsDto> {
    await this.requireResource(resourceId);
    return this.settings.getResource(resourceId);
  }

  @Put('resources/:resourceId/reader-ui-settings')
  @Auth('resources.update')
  @ApiOperation({ summary: 'Update reader UI settings of a resource', operationId: 'updateResourceReaderUiSettings' })
  @ApiResponse({ status: 200, type: ResourceReaderUiSettingsDto })
  async updateResourceSettings(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Body() dto: ResourceReaderUiSettingsDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ResourceReaderUiSettingsDto> {
    await this.requireResource(resourceId);
    await this.settings.setResource(resourceId, dto, req.user);
    this.slots.syncReaderEverywhere(undefined);
    return this.settings.getResource(resourceId);
  }

  @Get('attractap/readers/:readerId/reader-ui-settings')
  @Auth('resources.update')
  @ApiOperation({ summary: 'Reader UI settings of a reader', operationId: 'getReaderReaderUiSettings' })
  @ApiResponse({ status: 200, type: ReaderReaderUiSettingsDto })
  async getReaderSettings(@Param('readerId', ParseIntPipe) readerId: number): Promise<ReaderReaderUiSettingsDto> {
    await this.requireReader(readerId);
    return this.settings.getReader(readerId);
  }

  @Put('attractap/readers/:readerId/reader-ui-settings')
  @Auth('resources.update')
  @ApiOperation({ summary: 'Update reader UI settings of a reader', operationId: 'updateReaderReaderUiSettings' })
  @ApiResponse({ status: 200, type: ReaderReaderUiSettingsDto })
  async updateReaderSettings(
    @Param('readerId', ParseIntPipe) readerId: number,
    @Body() dto: ReaderReaderUiSettingsDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReaderReaderUiSettingsDto> {
    await this.requireReader(readerId);
    await this.settings.setReader(readerId, dto.widgetsEnabled, req.user);
    this.slots.syncReaderEverywhere(readerId);
    return this.settings.getReader(readerId);
  }

  @Get('attractap/readers/:readerId/reader-ui/contributions')
  @Auth('resources.update')
  @ApiOperation({
    summary: 'What each plugin contribution did on a reader: rendered, degraded or skipped with a reason',
    operationId: 'getReaderUiContributions',
  })
  @ApiResponse({ status: 200, type: [ReaderUiContributionStatusDto] })
  async getContributions(@Param('readerId', ParseIntPipe) readerId: number): Promise<ReaderUiContributionStatusDto[]> {
    await this.requireReader(readerId);
    return this.slots.contributionsAnywhere(readerId);
  }

  @Get('reader-ui/alerts')
  @AuthAny('resources.update', 'system.plugins.manage')
  @ApiOperation({ summary: 'Open reader UI alerts', operationId: 'getReaderUiAlerts' })
  @ApiResponse({ status: 200, type: [ReaderUiAlertDto] })
  async getAlerts(): Promise<ReaderUiAlertDto[]> {
    // Alerts of a reader that is not paired yet stay hidden, like the reader itself.
    const [open, paired] = await Promise.all([this.alerts.listOpen(), this.readers.getPairedReaders()]);
    const pairedIds = new Set(paired.map((reader) => reader.id));
    return open.filter((alert) => alert.readerId == null || pairedIds.has(alert.readerId));
  }

  @Post('reader-ui/alerts/:alertId/clear')
  @AuthAny('resources.update', 'system.plugins.manage')
  @ApiOperation({
    summary:
      'Clear a reader UI alert. Plugin alerts (open breaker, load failure) reset the plugin globally and need ' +
      'system.plugins.manage; a reader crash-loop alert needs resources.update; a reader time-zone-conflict ' +
      'alert needs either.',
    operationId: 'clearReaderUiAlert',
  })
  @ApiResponse({ status: 200, type: ReaderUiAlertDto })
  @ApiResponse({
    status: 403,
    description: `Missing the permission this alert kind needs, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`,
  })
  async clearAlert(
    @Param('alertId', ParseIntPipe) alertId: number,
    @Req() req: AuthenticatedRequest,
  ): Promise<ReaderUiAlertDto> {
    const alert = await this.alerts.findOpen(alertId);
    if (!alert) throw new NotFoundException('Alert not found or already cleared');
    const allowed = CLEAR_PERMISSIONS[alert.kind] ?? ['system.plugins.manage'];
    if (!allowed.some((permission) => req.user.effectivePermissions?.has(permission))) {
      throw new ForbiddenException('Insufficient permissions');
    }
    const cleared = await this.alerts.clear(alertId, req.user);
    if (!cleared) throw new NotFoundException('Alert not found or already cleared');
    return cleared;
  }
}
