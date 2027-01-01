// The slicer connection, the imported profiles and each printer's slicing settings (permission `printers.manage`).
import { Auth, NotAnMcpTool, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrinterAudit } from '../audit';
import { PrinterFailure } from '../control/failure';
import { isDualNozzle } from '../drivers/bambu/models';
import { MANAGE_PRINTERS } from '../permissions';
import { PrinterAdmin } from '../printers/admin.service';
import { SlicerClient, SlicerError } from '../slicer/client';
import { ImportProfileDto, SlicerSettingsDto, SlicingSetupDto } from '../slicer/dto';
import { SlicerProfiles, suggestMachine } from '../slicer/profiles.service';
import { SlicerSettings } from '../slicer/settings.service';
import { PrinterErrorsInterceptor } from './errors.interceptor';

/** Why the slicer is not connected, as the settings page tells it. */
export type SlicerState =
  'connected' | 'not_configured' | 'settings_invalid' | 'unauthorized' | 'unreachable' | 'certificate' | 'incompatible';

const STATES: readonly string[] = ['not_configured', 'settings_invalid', 'unauthorized', 'unreachable', 'certificate'];

@ApiTags('3D Printers')
@Auth(MANAGE_PRINTERS)
@UseInterceptors(PrinterErrorsInterceptor)
@Controller('printers')
export class SlicerAdminController {
  constructor(
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(SlicerClient) private readonly client: SlicerClient,
    @Inject(SlicerProfiles) private readonly profiles: SlicerProfiles,
    @Inject(PrinterAdmin) private readonly admin: PrinterAdmin,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
  ) {}

  @Get('slicer/settings')
  @ApiOperation({ summary: 'The slicer connection and limits; the token is never part of it' })
  view() {
    return this.settings.view();
  }

  @Put('slicer/settings')
  @NotAnMcpTool('takes the slicer token and connects to an address')
  @ApiOperation({ summary: 'Changes the slicer connection and limits' })
  async save(@Body() body: SlicerSettingsDto, @Req() request: AuthenticatedRequest) {
    await this.settings.save(body);
    await this.audit.recordSlicer('slicer_changed', request.user);
    return this.settings.view();
  }

  @Get('slicer/status')
  @ApiOperation({ summary: 'Whether the slicer answers, and its OrcaSlicer version' })
  async status(): Promise<{ state: SlicerState; orcaslicer: string | null }> {
    try {
      const version = await this.client.version();
      return { state: 'connected', orcaslicer: version.orcaslicer };
    } catch (error) {
      const problem = error instanceof SlicerError ? error.problem : 'unreachable';
      return { state: STATES.includes(problem) ? (problem as SlicerState) : 'incompatible', orcaslicer: null };
    }
  }

  /** Asks the slicer; its refusals become the plugin's. */
  private async ask<T>(question: Promise<T>): Promise<T> {
    try {
      return await question;
    } catch (error) {
      if (!(error instanceof SlicerError)) throw error;
      throw new PrinterFailure(error.problem === 'unknown_profile' ? 'profile_unknown' : 'slicer_unavailable');
    }
  }

  @Get('slicer/machines')
  @ApiOperation({ summary: 'The printer profiles that come with the slicer' })
  machines() {
    return this.ask(this.client.machines());
  }

  @Get('slicer/options')
  @ApiOperation({ summary: 'The process and filament profiles that fit a built-in or an imported printer profile' })
  options(
    @Query('vendor') vendor: string | undefined,
    @Query('machine') machine: string | undefined,
    @Query('imported') imported: string | undefined,
  ) {
    return this.ask(
      this.profiles.fitting(
        imported
          ? { source: 'imported', id: Number.parseInt(imported, 10) || 0 }
          : { source: 'builtin', vendor: String(vendor ?? ''), name: String(machine ?? '') },
      ),
    );
  }

  @Get('slicer/profiles')
  @ApiOperation({ summary: 'The imported OrcaSlicer profiles' })
  async imported() {
    return (await this.profiles.imported()).map(({ id, kind, name, createdAt }) => ({
      id,
      kind,
      name,
      createdAt: createdAt.toISOString(),
    }));
  }

  @Post('slicer/profiles')
  @NotAnMcpTool('stores a profile that contains machine commands')
  @ApiOperation({ summary: 'Imports an OrcaSlicer profile' })
  async import(@Body() body: ImportProfileDto, @Req() request: AuthenticatedRequest) {
    const { id, kind, name } = await this.profiles.import(body.content);
    await this.audit.recordSlicer('slicer_profile_imported', request.user, { profileName: name });
    return { id, kind, name };
  }

  @Delete('slicer/profiles/:profileId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Removes an imported profile' })
  async removeProfile(@Param('profileId', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    const { name } = await this.profiles.removeImported(id);
    await this.audit.recordSlicer('slicer_profile_removed', request.user, { profileName: name });
  }

  @Get(':id/slicing')
  @ApiOperation({ summary: 'The slicing settings of a printer' })
  async slicing(@Param('id', ParseIntPipe) id: number) {
    const printer = await this.admin.require(id);
    const row = await this.profiles.of(id);
    // Only a hint for an empty form: the page works without the slicer.
    const suggestion = row?.setup
      ? null
      : await this.client.machines().then(
          (machines) => suggestMachine(printer.model, machines),
          () => null,
        );
    return {
      membersMaySlice: row?.membersMaySlice ?? true,
      membersAdvanced: row?.membersAdvanced ?? true,
      setup: row?.setup ?? null,
      suggestion,
      /** Known to have two nozzles, which the slicer cannot be asked for yet. */
      hasTwoNozzles: isDualNozzle(printer.model),
    };
  }

  @Put(':id/slicing')
  @ApiOperation({ summary: 'Changes the slicing settings of a printer' })
  async saveSlicing(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SlicingSetupDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const printer = await this.admin.require(id);
    const row = await this.ask(this.profiles.save(printer, body));
    await this.audit.record('slicing_changed', request.user, id, { printerName: printer.name });
    return { membersMaySlice: row.membersMaySlice, membersAdvanced: row.membersAdvanced, setup: row.setup };
  }
}
