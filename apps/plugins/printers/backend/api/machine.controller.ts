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
import type { PrinterRights } from '../control/access.service';
import { PrinterControl } from '../control/control.service';
import { PrinterFailure } from '../control/failure';
import { suggestedMapping } from '../control/materials';
import type { MaterialSlot } from '../drivers/contract';
import { PrinterFiles, type Others } from '../files/file.service';
import { platesOf, type StoredPlate } from '../files/plates-of';
import { markOf, type Offered, type Whose } from '../slicer/readiness.service';
import { PrinterConnections } from '../printers/connections.service';
import type { FileRow, PrinterRow } from '../storage';
import { operationOf, PrinterCommandDto, PrinterOperationDto, StartPrintDto } from './dto';
import { PrinterErrorsInterceptor } from './errors.interceptor';
import { PRINT_RESULTS, PRINT_SORT_FIELDS, PrinterQueries, type PrintQuery } from './queries.service';

interface ImageResponse {
  setHeader(name: string, value: string): void;
}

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
    userId: userId === 'none' ? 'none' : userId && /^\d{1,9}$/.test(userId) ? Number(userId) : null,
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
    @Inject(PrinterConnections) private readonly connections: PrinterConnections,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
  ) {}

  @Get('overview')
  @ApiOperation({ summary: 'State and progress of the printers on the resources the caller may see' })
  overview(@Req() request: AuthenticatedRequest, @Query('resourceIds') resourceIds?: string) {
    const ids = String(resourceIds ?? '')
      .split(',')
      .map(Number)
      .filter((id) => Number.isInteger(id));
    return this.queries.overview(request.user, resourceIds === undefined ? undefined : ids);
  }

  @Get('resources/:resourceId')
  @ResourceVisible()
  @ApiOperation({ summary: 'The printer of a resource as the caller may see it, or null' })
  async ofResource(
    @Param('resourceId', ParseIntPipe) resourceId: number,
    @Req() request: AuthenticatedRequest,
    @Res() response: { json(body: unknown): void },
  ): Promise<void> {
    response.json(await this.queries.ofResource(request.user, resourceId));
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
    @Body() body: PrinterCommandDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const printer = await this.queries.visible(request.user, id);
    await this.control.command(request.user, printer, body.action, body.on);
  }

  @Post(':id/operations')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Filament, movement and temperatures; `sent`: it takes longer, the state of the printer tells the rest',
  })
  async operate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: PrinterOperationDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ result: 'done' | 'sent' }> {
    const printer = await this.queries.visible(request.user, id);
    return { result: await this.control.operate(request.user, printer, operationOf(body)) };
  }

  @Post(':id/start')
  @HttpCode(200)
  @ApiOperation({ summary: 'Starts one of the uploaded files; `sending`: it starts once the printer has the file' })
  async start(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: StartPrintDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ result: 'started' | 'sending' }> {
    const printer = await this.queries.visible(request.user, id);
    return { result: await this.control.startOrHandOver(request.user, printer, body) };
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

  /** One file with odd content must not cost the person the whole list: then it has no suggestion. */
  private suggestion(plate: StoredPlate, slots: MaterialSlot[], saved: unknown): number[] | null {
    try {
      return slots.length > 1 ? suggestedMapping(saved, plate.filaments, slots) : null;
    } catch {
      return null;
    }
  }

  /**
   * Whether deleting the file on this printer deletes it for good. Who only looks after this printer's resource takes
   * another person's file from here alone.
   */
  private isDeletedForGood = (file: FileRow, whose: Whose): boolean =>
    whose === null || typeof whose === 'number' || whose.maintainer === file.userId;

  /** What deleting the file here does on the other printers that offer it; null when there are none. */
  private async deletionElsewhere(
    file: FileRow,
    printerId: number,
    whose: Whose,
    others: Others,
  ): Promise<'deleted' | 'kept' | null> {
    if (!(await this.files.isElsewhere(file, printerId, others))) return null;
    // A result belongs to the printer it was made for: the identical ones lose it with it, whoever deletes it.
    return file.projectId !== null || this.isDeletedForGood(file, whose) ? 'deleted' : 'kept';
  }

  private async describeFile(
    printerId: number,
    { file, outdated }: Offered,
    names: Map<number, string>,
    whose: Whose,
    others: Others,
  ) {
    const username = names.get(file.userId);
    const slots = this.connections.snapshot(printerId).materials;
    return {
      id: file.id,
      name: file.name,
      sizeBytes: file.sizeBytes,
      uploader: username === undefined ? null : { id: file.userId, username },
      printerModel: file.printerModel,
      createdAt: file.createdAt.toISOString(),
      /** Set for a result of the slicer: the file it was sliced from. */
      projectId: file.projectId,
      /** Why it cannot be started here; null when it can. */
      outdated,
      elsewhere: await this.deletionElsewhere(file, printerId, whose, others),
      plates: platesOf(file).map((plate) => ({
        ...plate,
        nozzle: plate.nozzle ?? null,
        // A result of the slicer knows it for every printer.
        plateType: markOf(file).made?.plate ?? plate.plateType ?? null,
        suggestedMapping: this.suggestion(plate, slots, file.slotMapping),
      })),
    };
  }

  /** Whose files the caller sees here. */
  private async fileScope(request: AuthenticatedRequest, id: number) {
    const printer = await this.queries.visible(request.user, id);
    const rights = await this.control.rightsOf(request.user, printer);
    return { printer, rights, whose: await this.control.whose(request.user, rights) };
  }

  @Get(':id/files')
  @ApiOperation({ summary: 'The uploaded files of the caller (managers: everyone’s)' })
  async listFiles(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    const { printer, rights, whose } = await this.fileScope(request, id);
    const offered = await this.files.list(printer, whose);
    const names = await this.uploaders(
      request,
      printer,
      rights,
      offered.map(({ file }) => file),
    );
    const others = await this.files.others();
    return Promise.all(offered.map((item) => this.describeFile(id, item, names, whose, others)));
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
    const names = await this.uploaders(request, printer, rights, [file]);
    return this.describeFile(id, { file, outdated: null }, names, request.user.id, await this.files.others());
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
    const { printer, whose } = await this.fileScope(request, id);
    const image = await this.files.preview((await this.files.get(printer, fileId, whose)).file, plate);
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
    const { printer, whose } = await this.fileScope(request, id);
    const { file } = await this.files.get(printer, fileId, whose);
    const isForGood = this.isDeletedForGood(file, whose);
    const printers = isForGood ? await this.files.offeredOn(file, printer) : [printer];
    await (isForGood ? this.files.remove(file) : this.files.removeFrom(file, printer.id));
    for (const from of printers)
      await this.audit.record('file_deleted', request.user, from.id, {
        printerName: from.name,
        fileName: file.name,
        resourceId: from.resourceId ?? undefined,
      });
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
    return this.queries.printUsers(request.user, printer);
  }
}
