// The slicer page: a person's files, each on any printer they may use, their slices, and already sliced files. Every
// route checks on the server: what is common to all printers needs the owner or a manager of the printers, anything
// for a printer also the right to slice there.
import { Auth, type AuthenticatedRequest, type PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { MAX_PREVIEW_BYTES } from '../../shared/slicer/limits';
import { canonical, isCurrent, revisionOf, splitChoices, uploadStamp } from '../../shared/slicer/revision';
import type {
  CommonObject,
  JobView,
  Localized,
  OutdatedReason,
  ProjectHead,
  ProjectView,
  SliceChoices,
  SlicerPrinter,
} from '../../shared/slicer/types';
import { PrinterAudit } from '../audit';
import { PLUGIN_CONTEXT } from '../constants';
import { PrinterFailure } from '../control/failure';
import { driverById } from '../drivers/registry';
import { PrinterStore } from '../printers/store';
import { SlicerAccess, type SlicingGrant } from '../slicer/access.service';
import { atomically } from '../slicer/atomically';
import { SlicingData } from '../slicer/data.service';
import { SlicedPrintersDto, SliceProjectDto } from '../slicer/dto';
import { SlicerLibrary } from '../slicer/library.service';
import { SlicePlates, type PlateView } from '../slicer/plate.service';
import { inputOf, printerChoicesOf } from '../slicer/plates';
import { checkedChoices, SliceProjects } from '../slicer/projects.service';
import { SliceQueue } from '../slicer/queue.service';
import { FileReadiness, limitsOn } from '../slicer/readiness.service';
import { Slicing, type JobResult } from '../slicer/slice.service';
import type { PrinterRow, SliceJobRow, SliceProjectRow } from '../storage';
import { PrinterErrorsInterceptor } from './errors.interceptor';
import { PrinterQueries } from './queries.service';

interface BinaryResponse {
  setHeader(name: string, value: string): void;
}

const revisionOfView = ({ objects, choices, isNew, writes }: PlateView) => revisionOf(objects, choices, isNew, writes);

/** The settings all printers share. */
const commonOptions = (choices: SliceChoices): string => canonical(splitChoices(choices).common.advanced);

/** What only people with "More options" may change. */
const advancedOf = ({ advanced, process, profileStrength }: SliceChoices): string =>
  canonical([advanced, process, profileStrength]);

/** The id a client gave its write; one of our own, which it cannot know, when it gave none that can be one. */
const writeIdOf = (value = ''): string => (/^[\w-]{1,36}$/.test(value) ? value : randomUUID());

const projectView = (project: SliceProjectRow, printerId: number, view: PlateView): ProjectView => ({
  id: project.id,
  printerId,
  name: project.name,
  meshes: project.meshes as ProjectView['meshes'],
  objects: view.objects,
  choices: view.choices,
  lastUsedAt: project.lastUsedAt.toISOString(),
  revision: revisionOfView(view),
  writes: view.writes,
  isNew: view.isNew,
});

/** A sliced file is no use as a model; say where it can go only when a printer can print it. */
async function asModel<T>(printer: PrinterRow | null, upload: Promise<T>): Promise<T> {
  return upload.catch((error: unknown) => {
    const sliced = error instanceof PrinterFailure && error.code === 'model_sliced';
    if (sliced && printer && !driverById(printer.driver)?.fileExtensions.includes('.3mf'))
      throw new PrinterFailure('model_sliced_unprintable');
    throw error;
  });
}

/** More than any picture of a plate; the rest of the request is not read. */
const MAX_PICTURE_REQUEST_BYTES = 16 * 1024 * 1024;

/** A PNG picture of the plate. One that is too large or something else is left out: the slice counts. */
async function readPicture(body: Readable): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += (chunk as Buffer).length;
    if (size > MAX_PICTURE_REQUEST_BYTES)
      throw new PrinterFailure('file_too_large', { max: MAX_PICTURE_REQUEST_BYTES / 1024 / 1024 });
    if (size <= MAX_PREVIEW_BYTES) chunks.push(chunk as Buffer);
  }
  if (size > MAX_PREVIEW_BYTES) return undefined;
  const data = Buffer.concat(chunks);
  return data.length > 8 && data.readUInt32BE(0) === 0x89504e47 ? data : undefined;
}

const numberOf = (value: unknown): number => {
  if (typeof value !== 'string' || !/^\d{1,9}$/.test(value)) throw new PrinterFailure('no_printer');
  return Number(value);
};

@ApiTags('3D Printers')
@Auth()
@UseInterceptors(PrinterErrorsInterceptor)
@Controller('printers')
export class SlicerController {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly plugin: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(PrinterQueries) private readonly queries: PrinterQueries,
    @Inject(SlicerAccess) private readonly access: SlicerAccess,
    @Inject(SlicerLibrary) private readonly library: SlicerLibrary,
    @Inject(SliceProjects) private readonly projects: SliceProjects,
    @Inject(SlicePlates) private readonly plates: SlicePlates,
    @Inject(FileReadiness) private readonly readiness: FileReadiness,
    @Inject(SliceQueue) private readonly queue: SliceQueue,
    @Inject(Slicing) private readonly slicing: Slicing,
    @Inject(SlicingData) private readonly data: SlicingData,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
  ) {}

  /** The file, when it is the caller's or they manage the printers. */
  private async file(request: AuthenticatedRequest, fileId: number): Promise<SliceProjectRow> {
    const manager = await this.library.isManager(request.user);
    return this.projects.get(fileId, manager ? null : request.user.id);
  }

  private async printer(request: AuthenticatedRequest, printerId: number) {
    const printer = await this.queries.visible(request.user, printerId);
    const grant = await this.access.require(request.user, printer);
    return { printer, grant };
  }

  private async onPrinter(request: AuthenticatedRequest, fileId: number, printer: string | undefined) {
    const project = await this.file(request, fileId);
    return { project, ...(await this.printer(request, numberOf(printer))) };
  }

  /** Whoever manages the printers uses the file too, but it opens for its owner on the printer they chose. */
  private async use(request: AuthenticatedRequest, project: SliceProjectRow, printer: PrinterRow): Promise<void> {
    if (project.userId !== request.user.id) return this.projects.touch(project);
    await this.projects.touch(project, printer.id);
    await this.plates.touch(project.id, printer.id);
  }

  private viewOn(project: SliceProjectRow, grant: SlicingGrant, printer: PrinterRow): Promise<PlateView> {
    return this.plates.view(project, printer, grant.volume);
  }

  /* ----- the page ----- */

  @Get('slicer/overview')
  @ApiOperation({ summary: 'Whether the slicer page is offered to the caller, and the printers they may use' })
  overview(@Req() request: AuthenticatedRequest) {
    return this.library.overview(request.user);
  }

  @Get('slicer/library')
  @ApiOperation({ summary: 'The files of the caller; `all=true` for managers: everybody’s' })
  list(@Query('all') all: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.library.entries(request.user, all === 'true');
  }

  @Post('slicer/library')
  @ApiOperation({ summary: 'A new file from an STL, 3MF or OBJ sent as the raw request body' })
  async create(
    @Query('name') name: string | undefined,
    @Query('printer') printer: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ id: number }> {
    const chosen = printer === undefined ? null : (await this.printer(request, numberOf(printer))).printer;
    const usable = await this.library.usable(request.user);
    if (!usable.some((item) => item.slices && (!chosen || item.printer.id === chosen.id)))
      // Allowed to slice there, so what is left is a profile of its setup that was removed.
      throw new PrinterFailure(chosen ? 'profile_unknown' : 'slicing_disabled');
    const created = this.projects.create(request.user.id, String(name ?? ''), request, chosen?.id);
    return { id: (await asModel(chosen, created)).id };
  }

  @Get('slicer/library/:fileId')
  @ApiOperation({ summary: 'A file without a printer, and the printer to start with; opening it counts as using it' })
  async head(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<ProjectHead> {
    const project = await this.file(request, fileId);
    await this.projects.touch(project);
    const usable = await this.library.usable(request.user);
    return {
      id: project.id,
      name: project.name,
      isOwn: project.userId === request.user.id,
      owner: await this.library.ownerOf(request.user, project),
      meshes: project.meshes as ProjectHead['meshes'],
      objects: project.objects as CommonObject[],
      printerId: await this.library.preselect(request.user, project, usable),
    };
  }

  @Get('slicer/library/:fileId/printers')
  @ApiOperation({ summary: 'Where the file stands on each printer the caller may slice for' })
  async printers(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<(SlicerPrinter & { state: string; reason?: string })[]> {
    const project = await this.file(request, fileId);
    const usable = (await this.library.usable(request.user)).filter((item) => item.slices);
    const jobs = await this.queue.of([project.id]);
    const results = await this.store.tables.files.find({ where: { projectId: project.id } });
    const states = await this.library.states(project, usable, jobs, results);
    return usable.map((item) => {
      const { state, reason } = states.find((found) => found.printerId === item.printer.id) ?? { state: 'none' };
      return { ...this.library.view(item), state, reason };
    });
  }

  @Delete('slicer/library/:fileId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deletes a file with its models and results' })
  async remove(@Param('fileId', ParseIntPipe) fileId: number, @Req() request: AuthenticatedRequest): Promise<void> {
    const project = await this.file(request, fileId);
    const results = await this.store.tables.files.find({ where: { projectId: project.id } });
    await this.data.remove(project);
    for (const result of results) await this.recordFor('file_deleted', request, [result.printerId], result.name);
  }

  @Get(':id/slicer')
  @ApiOperation({ summary: 'What the editor needs about a printer, or null when slicing is not offered to the caller' })
  async context(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Res() response: { json(body: unknown): void },
  ): Promise<void> {
    const printer = await this.queries.visible(request.user, id);
    response.json(await this.access.context(request.user, printer));
  }

  @Get(':id/slicer/profiles')
  @ApiOperation({ summary: 'The printing profiles and filaments the caller may slice with on one nozzle' })
  async profiles(
    @Param('id', ParseIntPipe) id: number,
    @Query('nozzle') nozzle: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const { grant } = await this.printer(request, id);
    return this.access.profilesOn(grant, String(nozzle ?? grant.setup.nozzle));
  }

  /* ----- a file on a printer ----- */

  @Get('slicer/library/:fileId/view')
  @ApiOperation({ summary: 'The file as it stands on one printer' })
  async view(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Query('printer') printerId: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const { project, printer, grant } = await this.onPrinter(request, fileId, printerId);
    const view = await this.viewOn(project, grant, printer);
    await this.use(request, project, printer);
    return projectView(project, printer.id, view);
  }

  @Patch('slicer/library/:fileId')
  @ApiOperation({ summary: 'Changes the name, or the plate and choices as they stand on one printer' })
  async update(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Query('printer') printerId: string | undefined,
    @Body() sent: SliceProjectDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const { project, printer, grant } = await this.onPrinter(request, fileId, printerId);
    const body = sent.choices ? { ...sent, choices: checkedChoices(sent.choices) } : sent;
    // Measures what needs measuring before the transaction, which holds up every other write of the plugin.
    await this.viewOn(project, grant, printer);
    const { limits, check } = await this.access.checker(grant, body.choices);
    return atomically(this.plugin.persistence, async (scope) => {
      const row = await this.store.tables.sliceProjects.get(project.id, { scope });
      if (!row) throw new PrinterFailure('project_missing');
      const current = await this.plates.view(row, printer, grant.volume, scope);
      const stored = { revision: revisionOfView(current), writes: current.writes, isNew: current.isNew };
      // Another tab or device was here meanwhile: what it stored is not replaced unseen.
      if ((body.objects || body.choices) && !isCurrent(stored, body.revision ?? '', body.unanswered))
        throw new PrinterFailure('project_changed');
      if (!grant.advanced && body.choices && advancedOf(body.choices) !== advancedOf(current.choices)) {
        const { advanced } = body.choices;
        const isCommonSame = commonOptions({ ...current.choices, advanced }) === commonOptions(current.choices);
        // What an identical printer lent may count no longer: the person changed nothing they may not.
        throw new PrinterFailure(current.isNew && isCommonSame ? 'project_changed' : 'not_allowed');
      }
      const writeId = writeIdOf(body.writeId);
      const next = await this.projects.apply(
        scope,
        row,
        body,
        {
          limits,
          requireOffered: (choices) => check(choices, current.choices),
          objects: current.objects,
          choices: current.choices,
          writeId,
        },
        (objects, choices) =>
          this.plates.save(scope, row.id, printer.id, current, objects, choices, {
            id: writeId,
            differs: body.differs?.includes('printer'),
          }),
      );
      return projectView(next, printer.id, await this.plates.view(next, printer, grant.volume, scope));
    });
  }

  @Post('slicer/library/:fileId/models')
  @ApiOperation({ summary: 'Adds a model, sent as the raw request body, to the plate' })
  async addModel(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Query('name') name: string | undefined,
    @Query('printer') printerId: string | undefined,
    @Query('write') write: string | undefined,
    /** The write of what all printers share that the sender knows of. */
    @Query('seen') seen: string | undefined,
    /** Models no object uses any more that the sender may still put back, by id and separated by commas. */
    @Query('keep') keep: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<ProjectView> {
    const { project, printer, grant } = await this.onPrinter(request, fileId, printerId);
    // Measures what needs measuring before the transaction, which holds up every other write of the plugin.
    await this.viewOn(project, grant, printer);
    const writeId = writeIdOf(write);
    return asModel(
      printer,
      this.projects.addModel(project, String(name ?? ''), request, {
        // All of them: where the printer has no places yet, the others are measured too.
        prepare: (added) => this.plates.extents([...(project.objects as CommonObject[]), ...added]),
        stamp: (before) => uploadStamp(writeId, before, seen || null),
        keep: new Set(String(keep ?? '').split(',')),
        before: async (row, scope) => {
          const view = await this.plates.view(row, printer, grant.volume, scope);
          // The person sees the objects where this printer shows them: keep that, so only the new one looks for a place.
          if (view.isNew) await this.plates.save(scope, row.id, printer.id, view, null, null, { id: writeId });
        },
        after: async (row, scope) =>
          projectView(row, printer.id, await this.plates.view(row, printer, grant.volume, scope)),
      }),
    );
  }

  @Get('slicer/library/:fileId/meshes/:meshId')
  @ApiOperation({ summary: 'The triangles of one model' })
  async mesh(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Param('meshId') meshId: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: BinaryResponse,
  ): Promise<StreamableFile> {
    const project = await this.file(request, fileId);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=86400');
    return new StreamableFile(await this.projects.display(project, meshId), { type: 'application/octet-stream' });
  }

  /* ----- slices ----- */

  @Post('slicer/library/:fileId/slice')
  @ApiOperation({ summary: 'Queues a slice for one printer; the body may hold a PNG picture of the plate' })
  async slice(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Query('printer') printerId: string | undefined,
    @Query('revision') revision: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const picture = await readPicture(request);
    const { project, printer, grant } = await this.onPrinter(request, fileId, printerId);
    const shown = await this.viewOn(project, grant, printer);
    if (revision !== undefined && revision !== revisionOfView(shown)) throw new PrinterFailure('project_changed');
    // Refuses what cannot be sliced before it waits in the queue.
    const { setup } = await this.slicing.plan(printer, project, shown, grant.advanced);
    const known = await this.readiness.setupOf(printer);
    // The printer is set up from here on: its places and settings stay as they are. Read again where they are written:
    // what was stored meanwhile is not replaced by what was shown before, and the job waits for what is stored.
    const input = await atomically(this.plugin.persistence, async (scope) => {
      const row = await this.store.tables.sliceProjects.get(project.id, { scope });
      if (!row) throw new PrinterFailure('project_missing');
      const current = await this.plates.view(row, printer, grant.volume, scope);
      await this.plates.save(scope, row.id, printer.id, current, null, null);
      const plate = (await this.plates.of(row.id, scope)).find((item) => item.printerId === printer.id);
      return inputOf(row, plate, limitsOn(known, printerChoicesOf(plate).nozzle));
    });
    const job = await this.queue.enqueue({
      projectId: project.id,
      printerId: printer.id,
      userId: request.user.id,
      input,
      setup,
      advanced: grant.advanced,
      picture,
    });
    await this.use(request, project, printer);
    const meant = revisionOfView(shown);
    return this.jobView(job, project, printer, { revision: meant });
  }

  private async jobView(
    job: SliceJobRow,
    project: SliceProjectRow,
    printer: PrinterRow,
    { revision, outdatedReason }: { revision: string; outdatedReason?: OutdatedReason },
  ): Promise<JobView> {
    const result = job.result as JobResult | null;
    // A file deleted since is not there any more.
    const file = job.fileId === null ? null : await this.store.tables.files.get(job.fileId);
    return {
      id: job.id,
      projectId: project.id,
      printerId: printer.id,
      state: job.state as JobView['state'],
      error: (job.error as Localized | null) ?? null,
      notices: result?.notices ?? [],
      stats: result?.stats ?? null,
      fileId: file?.id ?? null,
      outdated: !!outdatedReason,
      ...(outdatedReason ? { outdatedReason } : {}),
      revision,
    };
  }

  /** The last slice this printer can show: its own, or one of an identical printer that counts here. */
  private async lastJob(project: SliceProjectRow, printer: PrinterRow) {
    const own = await this.queue.latest(project.id, printer.id);
    if (own) return { job: own, served: false };
    const file = await this.readiness.servedFor(project.id, printer);
    const job = file && (await this.queue.of([project.id])).find((item) => item.fileId === file.id);
    return job ? { job, served: true } : null;
  }

  @Get('slicer/library/:fileId/job')
  @ApiOperation({ summary: 'The last slice of a file for a printer, or null' })
  async job(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Query('printer') printerId: string | undefined,
    @Req() request: AuthenticatedRequest,
    @Res() response: { json(body: unknown): void },
  ): Promise<void> {
    const { project, printer, grant } = await this.onPrinter(request, fileId, printerId);
    const found = await this.lastJob(project, printer);
    if (!found) return void response.json(null);
    const { job, served } = found;
    const revision = revisionOfView(await this.viewOn(project, grant, printer));
    const shown = async (item: SliceJobRow) => {
      const made = (item.result as JobResult | null)?.made ?? null;
      const changed = served
        ? null
        : await this.readiness.changedSince({ input: item.input, setup: item.setup, made }, project, printer);
      return this.jobView(item, project, printer, { revision, outdatedReason: changed ?? undefined });
    };
    // A failed slice takes nothing away: the one that worked before it is still there to print.
    const before = job.state === 'failed' && !served ? await this.queue.lastDone(project.id, printer.id) : null;
    response.json({ ...(await shown(job)), ...(before ? { previous: await shown(before) } : {}) });
  }

  @Delete('slicer/library/:fileId/jobs/:jobId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cancels a waiting or running slice' })
  async cancel(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Param('jobId', ParseIntPipe) jobId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.file(request, fileId);
    const job = await this.queue.get(fileId, jobId);
    await this.printer(request, job.printerId);
    await this.queue.cancel(job);
  }

  @Get('slicer/library/:fileId/jobs/:jobId/toolpath')
  @ApiOperation({ summary: 'The layers of a finished slice for the preview' })
  async toolpath(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Param('jobId', ParseIntPipe) jobId: number,
    @Query('printer') printerId: string | undefined,
    @Query('detail') detail: string | undefined,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: BinaryResponse,
  ): Promise<StreamableFile> {
    const { project, printer } = await this.onPrinter(request, fileId, printerId);
    const job = await this.queue.get(project.id, jobId);
    const here =
      job.printerId === printer.id ||
      (job.fileId !== null && !!(await this.readiness.fileOn(printer, job.fileId, project.userId)));
    if (!here) throw new PrinterFailure('job_missing');
    if (job.state !== 'done' || !job.result) throw new PrinterFailure('job_not_ready');
    const path = this.slicing.path((job.result as JobResult).artifact, detail === 'low' ? 'path-low' : 'path');
    // It goes when the file is sliced again, which may be while somebody asks for it.
    await access(path).catch(() => {
      throw new PrinterFailure('job_outdated');
    });
    response.setHeader('X-Content-Type-Options', 'nosniff');
    // The layers of a result never change.
    response.setHeader('Cache-Control', 'private, max-age=86400');
    return new StreamableFile(createReadStream(path), { type: 'application/octet-stream' });
  }

  /* ----- already sliced files ----- */

  private async recordFor(
    action: 'uploaded' | 'file_deleted',
    request: AuthenticatedRequest,
    printerIds: readonly number[],
    fileName: string,
  ): Promise<void> {
    for (const printerId of printerIds) {
      const printer = await this.store.get(printerId);
      if (printer)
        await this.audit.record(action, request.user, printer.id, {
          printerName: printer.name,
          fileName,
          resourceId: printer.resourceId ?? undefined,
        });
    }
  }

  @Post('slicer/sliced')
  @ApiOperation({ summary: 'An already sliced file sent as the raw request body' })
  async upload(@Query('name') name: string | undefined, @Req() request: AuthenticatedRequest) {
    const { view, added } = await this.library.addSliced(request.user, String(name ?? ''), request);
    await this.recordFor('uploaded', request, added, view.name);
    return view;
  }

  @Get('slicer/sliced/:fileId')
  @ApiOperation({ summary: 'An already sliced file and the printers that could have it' })
  sliced(@Param('fileId', ParseIntPipe) fileId: number, @Req() request: AuthenticatedRequest) {
    return this.library.sliced(request.user, fileId);
  }

  @Put('slicer/sliced/:fileId/printers')
  @ApiOperation({ summary: 'The printers an already sliced file is offered on' })
  async setPrinters(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Body() body: SlicedPrintersDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const { added, view } = await this.library.setPrinters(request.user, fileId, body.printerIds);
    await this.recordFor('uploaded', request, added, view.name);
    return view;
  }

  @Delete('slicer/sliced/:fileId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deletes an already sliced file' })
  async removeSliced(
    @Param('fileId', ParseIntPipe) fileId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const { file, printerIds } = await this.library.removeSliced(request.user, fileId);
    await this.recordFor('file_deleted', request, printerIds, file.name);
  }
}
