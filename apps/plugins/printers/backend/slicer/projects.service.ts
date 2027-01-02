// The files of the slicer: the uploaded models, what is common to all printers and what each printer keeps of its own.
// Kept until the person deletes them or nobody used them for longer than the slicer settings allow.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { MAX_OBJECTS, MAX_POSITION, OBJECT_SCALE } from '../../shared/slicer/limits';
import { cleanName } from '../../shared/slicer/names';
import { invalidOption, PLATE_TYPES, type PrinterLimits } from '../../shared/slicer/options';
import { commonContent, commonObject, splitChoices } from '../../shared/slicer/revision';
import {
  DEFAULT_CHOICES,
  QUALITIES,
  SINGLE_MATERIAL,
  STRENGTHS,
  type CommonObject,
  type MeshInfo,
  type PlateObject,
  type SliceChoices,
  type WriteIds,
} from '../../shared/slicer/types';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterFailure } from '../control/failure';
import { modelBytes, requireRoom } from '../files/quota';
import { filesFolder } from '../files/storage-folder';
import { PrinterStore } from '../printers/store';
import type { SliceProjectRow } from '../storage';
import { atomically } from './atomically';
import { HeavyLimitError, runHeavy } from './heavy/run';
import { meshFile, type HeavyInput, type HeavyResult, type HeavyTask } from './heavy/tasks';
import { MAX_TRIANGLES, unpackedLimit } from './limits';
import { MODEL_EXTENSIONS, ModelError } from './mesh/types';
import { SlicerSettings } from './settings.service';

/** `<uuid>.<kind>`: uploads, meshes, pictures and layers; nothing else in the folder is ours. */
const STORED_FILE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(part|mesh|file|path|path-low|picture)$/;

const finite = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const slot = (value: unknown): value is number | null => value === null || finite(value, 0, 1000);

/** The objects with only their known fields, or a refusal. */
export function checkedObjects(objects: unknown, meshes: readonly MeshInfo[]): PlateObject[] {
  const invalid = () => new PrinterFailure('invalid_project');
  if (!Array.isArray(objects) || objects.length > MAX_OBJECTS) throw invalid();
  const ids = new Set<string>();
  let triangles = 0;
  const checked = (objects as PlateObject[]).map((object) => {
    const mesh = meshes.find((item) => item.id === object?.meshId);
    if (
      !mesh ||
      typeof object.id !== 'string' ||
      !/^[\w-]{1,64}$/.test(object.id) ||
      ids.has(object.id) ||
      !finite(object.x, -MAX_POSITION, MAX_POSITION) ||
      !finite(object.y, -MAX_POSITION, MAX_POSITION) ||
      !Array.isArray(object.rotation) ||
      object.rotation.length !== 4 ||
      !object.rotation.every((value) => finite(value, -1.001, 1.001)) ||
      Math.hypot(...object.rotation) < 0.5 ||
      !Array.isArray(object.scale) ||
      object.scale.length !== 3 ||
      !object.scale.every((value) => finite(value, OBJECT_SCALE.min, OBJECT_SCALE.max)) ||
      !slot(object.slot) ||
      !Array.isArray(object.paintSlots) ||
      object.paintSlots.length > mesh.paintColors.length ||
      !object.paintSlots.every(slot)
    )
      throw invalid();
    ids.add(object.id);
    triangles += mesh.triangles;
    return {
      id: object.id,
      meshId: mesh.id,
      name: cleanName(object.name) || mesh.name,
      x: object.x,
      y: object.y,
      rotation: object.rotation,
      scale: object.scale,
      slot: object.slot,
      paintSlots: object.paintSlots,
    };
  });
  if (triangles > MAX_TRIANGLES) throw new PrinterFailure('model_too_complex');
  return checked;
}

const isRecord = (value: unknown, max: number): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length <= max;

const isKey = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && value.length > 0 && value.length <= 300);

/** By printer slot, or for the one material. */
const isFilaments = (value: unknown): value is Record<string, string> =>
  isRecord(value, 64) &&
  Object.entries(value).every(
    ([place, key]) => (place === SINGLE_MATERIAL || /^\d{1,4}$/.test(place)) && key !== null && isKey(key),
  );

export function checkedChoices(choices: SliceChoices): SliceChoices {
  if (
    !QUALITIES.includes(choices?.quality) ||
    !STRENGTHS.includes(choices.strength) ||
    typeof choices.supports !== 'boolean' ||
    !isKey(choices.nozzle) ||
    !(choices.plate === null || PLATE_TYPES.includes(choices.plate)) ||
    !isKey(choices.process) ||
    typeof choices.profileStrength !== 'boolean' ||
    !isFilaments(choices.filaments) ||
    !isRecord(choices.advanced, 64) ||
    !Object.values(choices.advanced).every((value) => typeof value === 'number' || typeof value === 'string')
  )
    throw new PrinterFailure('invalid_project');
  const { quality, strength, supports, nozzle, plate, process, profileStrength, filaments, advanced } = choices;
  return {
    quality,
    strength,
    supports,
    nozzle,
    plate,
    process,
    profileStrength,
    filaments: { ...filaments },
    advanced: { ...advanced },
  };
}

/** A new object of a mesh, not placed on any printer yet. */
const objectOf = (mesh: MeshInfo): CommonObject => ({
  id: randomUUID(),
  meshId: mesh.id,
  name: mesh.name,
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});

export interface ProjectChange {
  name?: string;
  /** As they stand on the printer. */
  objects?: PlateObject[];
  choices?: SliceChoices;
  /**
   * The parts in which a change of the same client without an answer holds something else: they are marked with this
   * write even when nothing changes by it, so that one arriving late replaces nothing.
   */
  differs?: readonly (keyof WriteIds)[];
}

/** What a change is made against and stored for. */
export interface ChangeTarget {
  /** Of the nozzle the change is for. */
  limits: PrinterLimits;
  /** Refuses a changed nozzle, plate or profile that the printer does not offer. */
  requireOffered(changed: SliceChoices): void;
  /** The plate and choices as they are stored. */
  objects: PlateObject[];
  choices: SliceChoices;
  /** The id of the client's write. */
  writeId: string;
}

/** What adding a model needs from the printer the person has it open on. */
export interface Joining<T> {
  /** Runs before the transaction, which holds up every other write of the plugin. */
  prepare(added: readonly CommonObject[]): Promise<unknown>;
  /** What the file's write id becomes, told the one before. */
  stamp(before: string | null): string;
  /** Models that stay although no object uses them: the sender may put their objects back. */
  keep?: ReadonlySet<string>;
  /** Told the file as it is just before the model joins it. */
  before(row: SliceProjectRow, scope: PluginTransactionScope): Promise<void>;
  /** Reads the answer in the same transaction, so nobody else's change gets into it. */
  after(row: SliceProjectRow, scope: PluginTransactionScope): Promise<T>;
}

@Injectable()
export class SliceProjects {
  folder = join(filesFolder(), 'models');
  /** Who is sending a model right now: one at a time per person. */
  private readonly receiving = new Set<number>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  private get projects() {
    return this.store.tables.sliceProjects;
  }

  /** A heavy task about models, with its failures in words. */
  async heavy<T extends HeavyTask>(task: T, input: HeavyInput<T>, signal?: AbortSignal): Promise<HeavyResult<T>> {
    try {
      return await runHeavy(task, input, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof ModelError) throw new PrinterFailure(error.code);
      if (error instanceof HeavyLimitError) throw new PrinterFailure('model_too_complex');
      this.context.logger.warn?.(
        `A model could not be read (${task}): ${error instanceof Error ? error.message : error}`,
      );
      throw new PrinterFailure('model_unreadable');
    }
  }

  /** The person's files, the last used first; null: everybody's. */
  list(userId: number | null): Promise<SliceProjectRow[]> {
    return this.projects.find({
      where: userId === null ? {} : { userId },
      orderBy: [{ field: 'lastUsedAt', direction: 'desc' }],
      limit: 1000,
    });
  }

  /** The file, when `userId` (null: a manager) may see it. */
  async get(projectId: number, userId: number | null): Promise<SliceProjectRow> {
    const project = await this.projects.get(projectId);
    if (!project || (userId !== null && project.userId !== userId)) throw new PrinterFailure('project_missing');
    return project;
  }

  /** Opened, sliced or printed; `printerId` is the one it was used for. */
  async touch(project: SliceProjectRow, printerId?: number): Promise<void> {
    await this.projects.update(
      { id: project.id },
      { lastUsedAt: this.clock(), ...(printerId === undefined ? {} : { lastPrinterId: printerId }) },
    );
  }

  /** Reads an upload into meshes and stores them. */
  private async ingest(fileName: string, body: Readable): Promise<MeshInfo[]> {
    const extension = extname(fileName).toLowerCase();
    if (!(MODEL_EXTENSIONS as readonly string[]).includes(extension)) throw new PrinterFailure('file_type');
    const { maxModelMb } = await this.settings.limits();
    await mkdir(this.folder, { recursive: true });
    const path = join(this.folder, `${randomUUID()}.part`);
    try {
      let size = 0;
      await pipeline(
        body,
        async function* limit(source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            size += chunk.length;
            if (size > maxModelMb * 1024 * 1024) throw new PrinterFailure('model_too_large');
            yield chunk;
          }
        },
        createWriteStream(path),
      );
      if (size === 0) throw new PrinterFailure('file_empty');
      const meshes = await this.heavy('parse', {
        path,
        fileName,
        folder: this.folder,
        limits: { maxTriangles: MAX_TRIANGLES, maxUnpackedBytes: unpackedLimit(maxModelMb) },
        maxObjects: MAX_OBJECTS,
      });
      return meshes.map((mesh) => ({ ...mesh, name: cleanName(mesh.name) || 'model' }));
    } finally {
      await rm(path, { force: true });
    }
  }

  /** Takes a model of `userId` in, one at a time. Its meshes are removed again when `store` cannot keep them. */
  private async receive<T>(
    userId: number,
    fileName: string,
    body: Readable,
    store: (meshes: MeshInfo[]) => Promise<T>,
  ): Promise<T> {
    if (this.receiving.has(userId)) throw new PrinterFailure('upload_running');
    this.receiving.add(userId);
    try {
      const meshes = await this.ingest(fileName, body);
      try {
        return await store(meshes);
      } catch (error) {
        await this.removeMeshes(meshes);
        throw error;
      }
    } finally {
      this.receiving.delete(userId);
    }
  }

  private room(
    userId: number,
    { added = [], items = 0, dropped = [] }: { added?: readonly MeshInfo[]; items?: number; dropped?: MeshInfo[] },
    scope?: PluginTransactionScope,
  ) {
    return requireRoom(this.store, userId, { bytes: modelBytes(added), items, freed: modelBytes(dropped) }, { scope });
  }

  async create(userId: number, fileName: string, body: Readable, printerId?: number): Promise<SliceProjectRow> {
    await this.room(userId, { items: 1 });
    return this.receive(userId, fileName, body, (meshes) =>
      atomically(this.context.persistence, async (scope) => {
        // Again: other uploads may have finished meanwhile.
        await this.room(userId, { added: meshes, items: 1 }, scope);
        const { common } = splitChoices(DEFAULT_CHOICES);
        return this.projects.insert(
          {
            userId,
            name: cleanName(basename(fileName, extname(fileName))) || 'model',
            meshes,
            objects: meshes.map(objectOf),
            choices: common,
            lastPrinterId: printerId ?? null,
            lastUsedAt: this.clock(),
          },
          { scope },
        );
      }),
    );
  }

  /** Adds a model to the file as it is by then, and forgets the models that nothing needs any more. */
  addModel<T>(project: SliceProjectRow, fileName: string, body: Readable, joining: Joining<T>): Promise<T> {
    // Counts against the owner of the file, also when a manager adds it.
    return this.receive(project.userId, fileName, body, async (added) => {
      const fresh = added.map(objectOf);
      await joining.prepare(fresh);
      return atomically(this.context.persistence, async (scope) => {
        const row = await this.projects.get(project.id, { scope });
        if (!row) throw new PrinterFailure('project_missing');
        await joining.before(row, scope);
        const standing = row.objects as CommonObject[];
        const stored = row.meshes as MeshInfo[];
        const kept = stored.filter(
          (mesh) => joining.keep?.has(mesh.id) || standing.some((object) => object.meshId === mesh.id),
        );
        const dropped = stored.filter((mesh) => !kept.includes(mesh));
        const meshes = [...kept, ...added];
        const objects = [...standing, ...fresh];
        if (objects.length > MAX_OBJECTS) throw new PrinterFailure('invalid_project');
        const triangles = objects.reduce(
          (sum, object) => sum + (meshes.find((mesh) => mesh.id === object.meshId)?.triangles ?? 0),
          0,
        );
        if (triangles > MAX_TRIANGLES) throw new PrinterFailure('model_too_complex');
        await this.room(row.userId, { added, dropped }, scope);
        const next = { objects, meshes, writeId: joining.stamp(row.writeId ?? null), lastUsedAt: this.clock() };
        await this.projects.update({ id: row.id }, next, { scope });
        scope.afterCommit(() => this.release(dropped));
        return joining.after({ ...row, ...next }, scope);
      });
    });
  }

  /**
   * Takes a change made on a printer apart: what is common goes to the file, the rest to `plate`, which stores it for
   * that printer. Only what is new or changed is checked against the printer: a setting stored for another printer must
   * not block other edits.
   */
  async apply(
    scope: PluginTransactionScope,
    project: SliceProjectRow,
    change: ProjectChange,
    { limits, requireOffered, objects: shown, choices: stored, writeId }: ChangeTarget,
    plate: (objects: PlateObject[] | null, choices: SliceChoices | null) => Promise<void>,
  ): Promise<SliceProjectRow> {
    const choices = change.choices === undefined ? null : checkedChoices(change.choices);
    if (choices) {
      const changed = Object.entries(choices.advanced).filter(([key, value]) => stored.advanced[key] !== value);
      const refused = invalidOption(Object.fromEntries(changed), limits);
      if (refused) throw new PrinterFailure('invalid_option', { key: refused });
      requireOffered(choices);
    }
    const objects = change.objects === undefined ? null : checkedObjects(change.objects, project.meshes as MeshInfo[]);
    const name = cleanName(change.name);
    // The write is remembered only when it changes what all printers share, or another one of the client's on its way
    // would: else it would refuse their editors.
    const isShared =
      !!change.differs?.includes('common') ||
      commonContent(objects ?? shown, choices ?? stored) !== commonContent(shown, stored);
    const next = {
      ...(isShared ? { writeId } : {}),
      ...(name ? { name } : {}),
      ...(objects ? { objects: objects.map(commonObject) } : {}),
      ...(choices ? { choices: splitChoices(choices).common } : {}),
      lastUsedAt: this.clock(),
    };
    await this.projects.update({ id: project.id }, next, { scope });
    if (objects || choices) await plate(objects, choices);
    return { ...project, ...next };
  }

  /** The triangles of one mesh of the project, for the editor. */
  async display(project: SliceProjectRow, meshId: string): Promise<Uint8Array> {
    if (!(project.meshes as MeshInfo[]).some((mesh) => mesh.id === meshId)) throw new PrinterFailure('project_missing');
    return this.heavy('display', { folder: this.folder, meshId });
  }

  /**
   * Leaves the files of forgotten models to `removeStrayFiles`: a slice that has started still reads them. Counted as
   * changed now, so they stay for a while however old they are.
   */
  private async release(meshes: readonly MeshInfo[]): Promise<void> {
    const now = new Date();
    await Promise.all(meshes.map((mesh) => utimes(meshFile(this.folder, mesh.id), now, now).catch(() => undefined)));
  }

  private async removeMeshes(meshes: readonly MeshInfo[]): Promise<void> {
    await Promise.all(meshes.map((mesh) => rm(meshFile(this.folder, mesh.id), { force: true }))).catch((error) =>
      this.context.logger.warn?.(`A model file could not be removed: ${error}`),
    );
  }

  /** Files nobody changed since `before`, by the id they are named after: a process that ended may have left them. */
  async oldFiles(before: number): Promise<Map<string, string[]>> {
    const old = new Map<string, string[]>();
    for (const entry of await readdir(this.folder).catch(() => [])) {
      const id = STORED_FILE.exec(entry)?.[1];
      if (!id) continue;
      const path = join(this.folder, entry);
      const changed = await stat(path).catch(() => null);
      if (changed && changed.mtimeMs <= before) old.set(id, [...(old.get(id) ?? []), path]);
    }
    return old;
  }

  stored(id: number, scope: PluginTransactionScope): Promise<SliceProjectRow | null> {
    return this.projects.get(id, { scope });
  }

  /** The row, its plates with it, and the models once it is gone for good. */
  async remove(project: SliceProjectRow, scope: PluginTransactionScope): Promise<void> {
    await this.projects.delete({ id: project.id }, { scope });
    scope.afterCommit(() => this.removeMeshes(project.meshes as MeshInfo[]));
  }

  /** In the order of their ids, after `after`. */
  batch(after: number, limit: number): Promise<SliceProjectRow[]> {
    return this.projects.find({ where: { id: { gt: after } }, orderBy: [{ field: 'id' }], limit });
  }

  /** Projects nobody opened, sliced or printed since `before`. */
  stale(before: Date): Promise<SliceProjectRow[]> {
    return this.projects.find({ where: { lastUsedAt: { lt: before } }, limit: 200 });
  }
}
