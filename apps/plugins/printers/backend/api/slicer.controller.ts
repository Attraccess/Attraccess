// The slicer page: projects, their models, slices and results. Every route checks what the person may do with that
// printer; people see their own projects, managers all.
import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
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
  Query,
  Req,
  Res,
  StreamableFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { MAX_PREVIEW_BYTES } from '../../shared/slicer/limits';
import type { JobView, Localized, PlateObject, ProjectView, SliceChoices } from '../../shared/slicer/types';
import { PrinterAudit } from '../audit';
import { PrinterFailure } from '../control/failure';
import { driverById } from '../drivers/registry';
import { PrinterFiles } from '../files/file.service';
import { SlicerAccess } from '../slicer/access.service';
import { SlicingData } from '../slicer/data.service';
import { SliceDto, SliceProjectDto } from '../slicer/dto';
import { fingerprint } from '../slicer/fingerprint';
import { SliceProjects } from '../slicer/projects.service';
import { SliceQueue } from '../slicer/queue.service';
import { Slicing, type JobResult } from '../slicer/slice.service';
import type { PrinterRow, SliceJobRow, SliceProjectRow } from '../storage';
import { PrinterErrorsInterceptor } from './errors.interceptor';
import { PrinterQueries } from './queries.service';

interface BinaryResponse {
  setHeader(name: string, value: string): void;
}

/** Tells an editor whether the project still is the one it shows. */
const revisionOf = (project: SliceProjectRow): string => fingerprint(project, null);

const projectView = (project: SliceProjectRow): ProjectView => ({
  id: project.id,
  printerId: project.printerId,
  name: project.name,
  meshes: project.meshes as ProjectView['meshes'],
  objects: project.objects as PlateObject[],
  choices: project.choices as SliceChoices,
  lastUsedAt: project.lastUsedAt.toISOString(),
  revision: revisionOf(project),
});

/** The file `userId` saved this result as: the owner's is on the job, everyone else's beside it. */
const savedFile = (job: SliceJobRow, project: SliceProjectRow, userId: number): number | null =>
  userId === project.userId ? job.fileId : ((job.result as JobResult | null)?.copies?.[userId] ?? null);

/** `input` is what a slice of the project would be made from now. */
export function jobView(job: SliceJobRow, project: SliceProjectRow, userId: number, input: string): JobView {
  const result = job.result as JobResult | null;
  return {
    id: job.id,
    projectId: job.projectId,
    state: job.state as JobView['state'],
    error: (job.error as Localized | null) ?? null,
    notices: result?.notices ?? [],
    stats: result?.stats ?? null,
    fileId: savedFile(job, project, userId),
    outdated: job.input !== input,
    revision: revisionOf(project),
  };
}

/** A sliced file is no use as a model; say where it can go only when this printer can print it. */
async function forPrinter<T>(printer: PrinterRow, upload: Promise<T>): Promise<T> {
  return upload.catch((error: unknown) => {
    const sliced = error instanceof PrinterFailure && error.code === 'model_sliced';
    if (sliced && !driverById(printer.driver)?.fileExtensions.includes('.3mf'))
      throw new PrinterFailure('model_sliced_unprintable');
    throw error;
  });
}

/** More than any picture of a plate; the rest of the request is not read. */
const MAX_PICTURE_REQUEST_BYTES = 16 * 1024 * 1024;

/** A PNG picture of the plate. One that is too large or something else is left out: the result counts. */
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

/** The file of a result. It goes when the project is sliced again, which may be while somebody asks for it. */
async function requireResult(path: string): Promise<void> {
  await access(path).catch(() => {
    throw new PrinterFailure('job_outdated');
  });
}

/** Opened only when it is read: a stream that fails before anybody listens would end the server. */
async function* readResult(path: string): AsyncGenerator<Buffer> {
  try {
    yield* createReadStream(path) as AsyncIterable<Buffer>;
  } catch (error) {
    throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new PrinterFailure('job_outdated') : error;
  }
}

@ApiTags('3D Printers')
@Auth()
@UseInterceptors(PrinterErrorsInterceptor)
@Controller('printers')
export class SlicerController {
  constructor(
    @Inject(PrinterQueries) private readonly queries: PrinterQueries,
    @Inject(SlicerAccess) private readonly access: SlicerAccess,
    @Inject(SliceProjects) private readonly projects: SliceProjects,
    @Inject(SliceQueue) private readonly queue: SliceQueue,
    @Inject(Slicing) private readonly slicing: Slicing,
    @Inject(SlicingData) private readonly data: SlicingData,
    @Inject(PrinterFiles) private readonly files: PrinterFiles,
    @Inject(PrinterAudit) private readonly audit: PrinterAudit,
  ) {}

  private async scope(request: AuthenticatedRequest, printerId: number) {
    const printer = await this.queries.visible(request.user, printerId);
    const grant = await this.access.require(request.user, printer);
    return { printer, grant, owner: grant.manager ? null : request.user.id };
  }

  private async project(request: AuthenticatedRequest, printerId: number, projectId: number) {
    const scope = await this.scope(request, printerId);
    return { ...scope, project: await this.projects.get(printerId, projectId, scope.owner) };
  }

  @Get(':id/slicer')
  @ApiOperation({ summary: 'What the slicer page needs, or null when slicing is not offered to the caller' })
  async context(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Res() response: { json(body: unknown): void },
  ): Promise<void> {
    const printer = await this.queries.visible(request.user, id);
    response.json(await this.access.context(request.user, printer));
  }

  @Get(':id/projects')
  @ApiOperation({ summary: 'The kept slicing projects of the caller (managers: everyone’s)' })
  async list(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest) {
    const { printer, grant, owner } = await this.scope(request, id);
    const rows = await this.projects.list(id, owner);
    // Managers see everybody's, so they are told whose, under the same rule as for the files.
    const names = grant.manager
      ? await this.queries.namesFor(
          request.user,
          printer,
          rows.map((row) => row.userId),
        )
      : new Map<number, string>();
    return rows.map(({ id: projectId, name, userId, lastUsedAt }) => ({
      id: projectId,
      name,
      userId,
      owner: names.get(userId) ?? null,
      lastUsedAt: lastUsedAt.toISOString(),
    }));
  }

  @Post(':id/projects')
  @ApiOperation({ summary: 'A new project from an STL, 3MF or OBJ sent as the raw request body' })
  async create(
    @Param('id', ParseIntPipe) id: number,
    @Query('name') name: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const { printer, grant } = await this.scope(request, id);
    const created = this.projects.create(printer, request.user.id, String(name ?? ''), request, grant.machine.volume);
    return projectView(await forPrinter(printer, created));
  }

  @Get(':id/projects/:projectId')
  @ApiOperation({ summary: 'One project; opening it counts as using it' })
  async one(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Req() request: AuthenticatedRequest,
  ) {
    const { project } = await this.project(request, id, projectId);
    await this.projects.touch(project);
    return projectView(project);
  }

  @Patch(':id/projects/:projectId')
  @ApiOperation({ summary: 'Changes the name, the plate or the choices' })
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body() body: SliceProjectDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const { project, grant } = await this.project(request, id, projectId);
    const changed = body.choices?.advanced;
    if (!grant.advanced && changed && Object.keys(changed).length > 0) throw new PrinterFailure('not_allowed');
    return projectView(await this.projects.update(project, body, grant.machine.limits));
  }

  @Delete(':id/projects/:projectId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Deletes a project with its models' })
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    const { project } = await this.project(request, id, projectId);
    await this.data.remove(project);
  }

  @Post(':id/projects/:projectId/models')
  @ApiOperation({ summary: 'Adds a model, sent as the raw request body, to the plate' })
  async addModel(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query('name') name: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    const { printer, project, grant } = await this.project(request, id, projectId);
    const { user } = request;
    const added = this.projects.addModel(project, user.id, String(name ?? ''), request, grant.machine.volume);
    return projectView(await forPrinter(printer, added));
  }

  @Get(':id/projects/:projectId/meshes/:meshId')
  @ApiOperation({ summary: 'The triangles of one model' })
  async mesh(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Param('meshId') meshId: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: BinaryResponse,
  ): Promise<StreamableFile> {
    const { project } = await this.project(request, id, projectId);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=86400');
    return new StreamableFile(await this.projects.display(project, meshId), { type: 'application/octet-stream' });
  }

  @Post(':id/projects/:projectId/slice')
  @ApiOperation({ summary: 'Queues a slice of the project as it is stored' })
  async slice(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body() body: SliceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const { printer, project, grant } = await this.project(request, id, projectId);
    if (body.revision !== undefined && body.revision !== revisionOf(project))
      throw new PrinterFailure('project_changed');
    const { advanced } = project.choices as SliceChoices;
    if (!grant.advanced && Object.keys(advanced).length > 0) throw new PrinterFailure('not_allowed');
    // Refuses what cannot be sliced before it waits in the queue.
    await this.slicing.plan(printer, project);
    const job = await this.queue.enqueue(project, request.user.id);
    return jobView(job, project, request.user.id, job.input);
  }

  @Get(':id/projects/:projectId/job')
  @ApiOperation({ summary: 'The last slice of a project, or null' })
  async job(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Req() request: AuthenticatedRequest,
    @Res() response: { json(body: unknown): void },
  ): Promise<void> {
    const { project } = await this.project(request, id, projectId);
    const job = await this.queue.latest(projectId);
    if (!job) return void response.json(null);
    const view = jobView(job, project, request.user.id, await this.slicing.inputOf(project));
    // A file deleted since is not saved any more.
    if (view.fileId !== null && !(await this.files.get(id, view.fileId, null).catch(() => null))) view.fileId = null;
    response.json(view);
  }

  @Delete(':id/projects/:projectId/jobs/:jobId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cancels a waiting or running slice' })
  async cancel(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Param('jobId', ParseIntPipe) jobId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    await this.project(request, id, projectId);
    await this.queue.cancel(await this.queue.get(projectId, jobId));
  }

  private async finished(request: AuthenticatedRequest, id: number, projectId: number, jobId: number) {
    const scope = await this.project(request, id, projectId);
    const job = await this.queue.get(projectId, jobId);
    if (job.state !== 'done' || !job.result) throw new PrinterFailure('job_not_ready');
    return { ...scope, job, result: job.result as JobResult };
  }

  @Get(':id/projects/:projectId/jobs/:jobId/toolpath')
  @ApiOperation({ summary: 'The layers of a finished slice for the preview' })
  async toolpath(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Param('jobId', ParseIntPipe) jobId: number,
    @Query('detail') detail: string | undefined,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: BinaryResponse,
  ): Promise<StreamableFile> {
    const { result } = await this.finished(request, id, projectId, jobId);
    const path = this.slicing.path(result.artifact, detail === 'low' ? 'path-low' : 'path');
    await requireResult(path);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    // The layers of a result never change.
    response.setHeader('Cache-Control', 'private, max-age=86400');
    return new StreamableFile(createReadStream(path), { type: 'application/octet-stream' });
  }

  @Post(':id/projects/:projectId/jobs/:jobId/save')
  @ApiOperation({ summary: 'Puts the result into "My files"; the body may hold a PNG picture of the plate' })
  async save(
    @Param('id', ParseIntPipe) id: number,
    @Param('projectId', ParseIntPipe) projectId: number,
    @Param('jobId', ParseIntPipe) jobId: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ fileId: number }> {
    await this.finished(request, id, projectId, jobId);
    const preview = await readPicture(request);
    // Read again: the picture may have taken a while to arrive.
    const { printer, project, job, result } = await this.finished(request, id, projectId, jobId);
    if (job.input !== (await this.slicing.inputOf(project))) throw new PrinterFailure('job_outdated');
    // Saved already by the caller, and still there: the same file again.
    const saved = savedFile(job, project, request.user.id);
    if (saved !== null) {
      const existing = await this.files.get(id, saved, request.user.id).catch(() => null);
      if (existing) return { fileId: existing.id };
    }
    const file = await this.files.save(
      printer,
      request.user.id,
      `${project.name}${result.extension}`,
      Readable.from(readResult(this.slicing.path(result.artifact, 'file'))),
      { preview, slotMapping: result.slotMapping },
    );
    if (request.user.id === project.userId) await this.queue.saved(job.id, file.id);
    else await this.queue.savedCopy(job, request.user.id, file.id);
    await this.audit.record('uploaded', request.user, id, {
      printerName: printer.name,
      fileName: file.name,
      resourceId: printer.resourceId ?? undefined,
    });
    return { fileId: file.id };
  }
}
