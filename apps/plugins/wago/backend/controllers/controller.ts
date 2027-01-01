import { Auth, type AuthenticatedRequest, type PluginContext, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { ApiBody } from '@nestjs/swagger';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { WagoApplyDto, WagoSaveDraftDto } from '../configuration/dto';
import { WagoSettingsDto } from './dto';
import { WagoAudit, wagoAuditPrincipal } from '../audit/index';
import type { ControllerRemoval } from '../../shared/management';
import { WagoRemovalService } from './removal.service';
import { WagoService } from './service';
import { WAGO_PERMISSION } from '../permissions';

@Auth(WAGO_PERMISSION)
@Controller('wago')
export class WagoControllerApi {
  public constructor(
    @Inject(WagoService) protected readonly wago: WagoService,
    @Inject(WagoRemovalService) protected readonly removal: WagoRemovalService,
    @Inject(Symbol.for('attraccess.plugin.context')) context?: PluginContext,
  ) {
    this.audit = new WagoAudit(context as PluginContext);
  }

  protected readonly audit: WagoAudit;

  @ApiBody({ type: WagoApplyDto, required: false })
  @Post('controllers/:id/configuration/apply')
  applyDraft(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest, @Body() body?: WagoApplyDto) {
    return this.wago.applyDraft(
      id,
      { force: body?.force === true, expectedDraft: body?.expectedDraft },
      wagoAuditPrincipal(request),
    );
  }

  @Post('controllers/:id/configuration/revisions/:revision/restore') restoreRevision(
    @Param('id', ParseIntPipe) id: number,
    @Param('revision', ParseIntPipe) revision: number,
  ) {
    return this.wago.restoreRevision(id, revision);
  }

  @Get('controllers/:id/configuration/revisions') revisions(
    @Param('id', ParseIntPipe) id: number,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    return this.wago.revisionsFor(id, Number(offset), Number(limit));
  }

  @Post('controllers/:id/configuration/draft') saveDraft(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: WagoSaveDraftDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.wago.saveDraft(id, body.snapshot, body.metadata, wagoAuditPrincipal(request), body.expectedDraft);
  }

  @Get('controllers/:id/configuration/baseline') baseline(@Param('id', ParseIntPipe) id: number) {
    return this.wago.getConfigurationBaseline(id);
  }

  @Get('controllers/:id/configuration/draft') draft(@Param('id', ParseIntPipe) id: number) {
    return this.wago.getDraft(id);
  }

  // Removal gives the CC100 back with its factory login, like the setup in reverse.
  @NotAnMcpTool('Host lifecycle: decommissions the PLC and resets its root password')
  @Delete('controllers/:id')
  async removeController(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Query('force') force?: string,
  ): Promise<ControllerRemoval> {
    if (force !== undefined && force !== 'true' && force !== 'false')
      throw new BadRequestException('force must be true or false');
    const forced = force === 'true';
    return this.audit.run(wagoAuditPrincipal(request), id, forced ? 'forced_unclaim' : 'unclaim', {}, () =>
      this.removal.remove(id, forced),
    );
  }

  @Post('controllers/:id/commands')
  manualCommand(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Record<string, unknown>, // no DTO class: the command parser refuses unknown keys
    @Req() request: AuthenticatedRequest,
  ) {
    return this.wago.manualCommand(id, body, wagoAuditPrincipal(request));
  }

  @Post('settings')
  setSettings(@Body() body: WagoSettingsDto) {
    return this.wago.setSettings(body.defaultMqttServerId, body.operationalPrefix);
  }

  @Get('settings')
  settings() {
    return this.wago.getSettings();
  }

  @Get('controllers') list() {
    return this.wago.list();
  }
}
