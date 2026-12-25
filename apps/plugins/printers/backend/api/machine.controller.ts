// What members use: the printer of a machine, its camera, control, files and history. Every route checks what the
// person may do with that printer.
import { Auth, ResourceVisible, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrinterAudit } from '../audit';
import { PrinterCamera } from '../camera.service';
import { PrinterAccess, type PrinterRights } from '../control/access.service';
import { PrinterControl, type ControlAction, type StartRequest } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { matchMaterials } from '../control/materials';
import { PrinterFiles, type StoredPlate } from '../files/file.service';
import { PrinterConnections } from '../printers/connections.service';
import { PrinterStore } from '../printers/store';
import type { FileRow, PrinterRow } from '../storage';
import { PrinterErrorsInterceptor } from './errors.interceptor';
import { PRINT_RESULTS, PRINT_SORT_FIELDS, PrinterQueries, type PrintQuery } from './queries.service';

interface ImageResponse {
  setHeader(name: string, value: string): void;
}

const CONTROL_ACTIONS: readonly ControlAction[] = ['pause', 'resume', 'cancel', 'light'];
const integer = (value: unknown, fallback: number, max: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

export function parsePrintQuery(query: Record<string, string | undefined>): PrintQuery {
  const userId = query['userId'];
  return {
    page: integer(query['page'], 1, 100_000),
    limit: integer(query['limit'], 20, 100),
    sortBy: PRINT_SORT_FIELDS.find((field) => field === query['sortBy']) ?? 'startedAt',
    sortDirection: query['sortDirection'] === 'asc' ? 'asc' : 'desc',
    search: String(query['search'] ?? '')
      .trim()
      .slice(0, 200),
    result: PRINT_RESULTS.find((result) => result === query['result']) ?? null,
    userId: userId === 'none' ? 'none' : userId && /^\d+$/.test(userId) ? Number(userId) : null,
  };
}

@ApiTags('3D Printers')
@Auth()
@UseInterceptors(PrinterErrorsInterceptor)
@Controller('printers')
export class PrinterMachineController {
  constructor(
    @Inject(PrinterQueries) private readonly queries: PrinterQueries,
    @Inject(PrinterControl) private readonly control: PrinterControl,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PrinterCamera) private readonly camera: PrinterCamera,
    @Inject(PrinterAccess) private readonly access: PrinterAccess,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'State and progress of the printers on the machines the caller may see' })
  overview(@Req() request: AuthenticatedRequest, @Query('resourceIds') resourceIds?: string) {
    const ids = String(resourceIds ?? '')
      .split(',')
      .map(Number)
      .filter((id) => Number.isInteger(id));
    return this.queries.overview(request.user, resourceIds === undefined ? undefined : ids);
  }

  @Get('resources/:resourceId')
  @ResourceVisible()
  @ApiOperation({ summary: 'The printer of a machine as the caller may see it, or null' })
  async ofResource(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() request: AuthenticatedRequest,
    @Res() response: { json(body: unknown): void },
  ): Promise<void> {
    response.json(await this.queries.ofResource(request.user, resourceId));
  }

  @Get(':id/view')
  @ApiOperation({ summary: 'One printer as the caller may see it' })
  async view(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    return this.queries.view(request.user, await this.queries.visible(request.user, id));
  }

  @Get(':id/camera')
  @ApiOperation({ summary: 'One current camera picture' })
  async picture(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: ImageResponse,
  ): Promise<StreamableFile> {
    const printer = await this.queries.visible(request.user, id);
    const rights = await this.control.rightsOf(request.user, printer);
    // With a session it is the printer's settings that say no, not the missing session.
    if (!rights.camera) throw new PrinterFailure(rights.hasSession ? 'not_allowed' : 'no_session');
    const image = await this.camera.snapshot(id);
    if (!image) throw new NotFoundException('No camera picture.');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(image.data, { type: image.contentType });
  }

  @Post(':id/commands')
  @HttpCode(204)
  @ApiOperation({ summary: 'Pause, resume, cancel or light' })
  async command(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { action?: string; on?: boolean },
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const printer = await this.queries.visible(request.user, id);
    const action = CONTROL_ACTIONS.find((item) => item === body?.action);
    if (!action) throw new PrinterFailure('not_supported');
    await this.control.command(request.user, printer, action, typeof body.on === 'boolean' ? body.on : undefined);
  }

  @Post(':id/start')
  @HttpCode(204)
  @ApiOperation({ summary: 'Starts one of the uploaded files' })
  async start(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: StartRequest,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const printer = await this.queries.visible(request.user, id);
    const fileId = Number(body?.fileId);
    if (!Number.isInteger(fileId)) throw new PrinterFailure('file_missing');
    await this.control.start(request.user, printer, {
      fileId,
      bedConfirmed: body.bedConfirmed === true,
      plate: Number.isInteger(body.plate) ? body.plate : undefined,
      materialMapping:
        Array.isArray(body.materialMapping) && body.materialMapping.every((slot) => Number.isInteger(slot))
          ? body.materialMapping.slice(0, 32)
          : undefined,
    });
  }

  /** Who uploaded what, told to managers who may see who uses the machine. */
  private uploaders(
    request: AuthenticatedRequest,
    printer: PrinterRow,
    rights: PrinterRights,
    files: FileRow[],
  ): Promise<Map<number, string>> {
    if (!rights.manager) return Promise.resolve(new Map());
    return this.queries.namesFor(
      request.user,
      printer,
      files.map((file) => file.userId),
    );
  }

  private async describeFile(printerId: number, file: FileRow, names: Map<number, string>) {
    const username = names.get(file.userId);
    const slots = this.connections.snapshot(printerId).materials;
    return {
      id: file.id,
      name: file.name,
      sizeBytes: file.sizeBytes,
      userId: file.userId,
      uploader: username === undefined ? null : { id: file.userId, username },
      printerModel: file.printerModel,
      createdAt: file.createdAt.toISOString(),
      plates: (file.plates as StoredPlate[]).map((plate) => ({
        ...plate,
        suggestedMapping: slots.length > 1 ? matchMaterials(plate.filaments, slots) : null,
      })),
    };
  }

  /** Files are one's own; managers see all. */
  private async fileScope(request: AuthenticatedRequest, id: number) {
    const printer = await this.queries.visible(request.user, id);
    const rights = await this.control.rightsOf(request.user, printer);
    return { printer, rights, owner: rights.manager ? null : request.user.id };
  }

  @Get(':id/files')
  @ApiOperation({ summary: 'The uploaded files of the caller (managers: everyone’s)' })
  async listFiles(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    const { printer, rights, owner } = await this.fileScope(request, id);
    const rows = await this.files.list(id, owner);
    const names = await this.uploaders(request, printer, rights, rows);
    return Promise.all(rows.map((row) => this.describeFile(id, row, names)));
  }

  @Post(':id/files')
  @ApiOperation({ summary: 'Uploads a sliced file as the raw request body; `name` is the file name' })
  async upload(
    @Param('id', ParseIntPipe) id: number,
    @Query('name') name: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const { printer, rights } = await this.fileScope(request, id);
    if (!rights.upload) throw new PrinterFailure('not_allowed');
    const file = await this.files.save(printer, request.user.id, String(name ?? ''), request);
    await this.audit.record('uploaded', request.user, id, {
      printerName: printer.name,
      fileName: file.name,
      resourceId: printer.resourceId ?? undefined,
    });
    return this.describeFile(id, file, await this.uploaders(request, printer, rights, [file]));
  }

  @Get(':id/files/:fileId/preview/:plate')
  @ApiOperation({ summary: 'The preview picture inside an uploaded file' })
  async preview(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Param('plate', ParseIntPipe) plate: number,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: ImageResponse,
  ): Promise<StreamableFile> {
    const { owner } = await this.fileScope(request, id);
    const image = await this.files.preview(await this.files.get(id, fileId, owner), plate);
    if (!image) throw new NotFoundException('No preview.');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(image, { type: image[0] === 0x89 ? 'image/png' : 'image/jpeg' });
  }

  @Delete(':id/files/:fileId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deletes an uploaded file' })
  async removeFile(
    @Param('id', ParseIntPipe) id: number,
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const { printer, owner } = await this.fileScope(request, id);
    const file = await this.files.get(id, fileId, owner);
    await this.files.remove(file);
    await this.audit.record('file_deleted', request.user, id, { printerName: printer.name, fileName: file.name });
  }

  @Get(':id/prints')
  @ApiOperation({ summary: 'The history of prints of a printer (managers)' })
  async prints(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: Record<string, string | undefined>,
    @Req() request: AuthenticatedRequest,
  ) {
    const printer = await this.queries.managed(request.user, id);
    return this.queries.prints(request.user, printer, parsePrintQuery(query));
  }

  @Get(':id/print-users')
  @ApiOperation({ summary: 'The people who appear in the history of a printer (managers)' })
  async printUsers(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    const printer = await this.queries.managed(request.user, id);
    return this.queries.printUsers(printer);
  }
}
