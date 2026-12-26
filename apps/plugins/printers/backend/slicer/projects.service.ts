// Slicing projects: the uploaded models, where they stand and what was chosen. Kept until the person deletes them or
// nobody used them for longer than the slicer settings allow.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { around, freeSpots, placesOnBed, type Rect } from '../../shared/slicer/geometry';
import { MAX_OBJECTS } from '../../shared/slicer/limits';
import { invalidOption, type PrinterLimits } from '../../shared/slicer/options';
import {
  DEFAULT_CHOICES,
  QUALITIES,
  STRENGTHS,
  type BuildVolume,
  type MeshInfo,
  type PlateObject,
  type SliceChoices,
  type Vec3,
} from '../../shared/slicer/types';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterFailure } from '../control/failure';
import { filesFolder } from '../files/storage-folder';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, SliceProjectRow } from '../storage';
import { atomically } from './atomically';
import { HeavyLimitError, runHeavy } from './heavy/run';
import { meshFile, type HeavyInput, type HeavyResult, type HeavyTask } from './heavy/tasks';
import { MAX_PROJECTS_PER_USER, MAX_TRIANGLES, unpackedLimit } from './limits';
import { MODEL_EXTENSIONS, ModelError } from './mesh/types';
import { SlicerSettings } from './settings.service';

export interface ProjectPatch {
  name?: string;
  objects?: PlateObject[];
  choices?: SliceChoices;
}

const MAX_NAME = 200;
/** Extents kept to be used again; one is three numbers. */
const MAX_MEASURED = 2000;
/** `<uuid>.<kind>`: uploads, meshes and results; nothing else in the folder is ours. */
const STORED_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(part|mesh|file|path|path-low)$/;

/** A name without what cannot be stored: control characters and halves of surrogate pairs. */
export const cleanName = (name: unknown): string =>
  String(name ?? '')
    .slice(0, MAX_NAME)
    .replace(/\p{Cc}|\p{Cs}/gu, '')
    .trim();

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
      !finite(object.x, -10_000, 10_000) ||
      !finite(object.y, -10_000, 10_000) ||
      !Array.isArray(object.rotation) ||
      object.rotation.length !== 4 ||
      !object.rotation.every((value) => finite(value, -1.001, 1.001)) ||
      Math.hypot(...object.rotation) < 0.5 ||
      !Array.isArray(object.scale) ||
      object.scale.length !== 3 ||
      !object.scale.every((value) => finite(value, 0.001, 1000)) ||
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

export function checkedChoices(choices: SliceChoices): SliceChoices {
  const advanced = choices?.advanced;
  if (
    !QUALITIES.includes(choices?.quality) ||
    !STRENGTHS.includes(choices.strength) ||
    typeof choices.supports !== 'boolean' ||
    !(choices.material === null || typeof choices.material === 'string') ||
    !advanced ||
    typeof advanced !== 'object' ||
    Array.isArray(advanced) ||
    Object.keys(advanced).length > 64
  )
    throw new PrinterFailure('invalid_project');
  const { quality, strength, supports, material } = choices;
  return { quality, strength, supports, material, advanced: { ...advanced } };
}

/** Puts the new objects on the bed: all arranged when nothing was there, else into free spots beside the others. */
export function placeNew(
  meshes: readonly MeshInfo[],
  volume: BuildVolume,
  occupied: readonly Rect[] = [],
): PlateObject[] {
  const sizes = meshes.map(({ size }): [number, number] => [size[0], size[1]]);
  const places = occupied.length === 0 ? placesOnBed(sizes, volume) : freeSpots(sizes, volume, occupied);
  return meshes.map((mesh, index) => ({
    id: randomUUID(),
    meshId: mesh.id,
    name: mesh.name,
    x: places[index][0],
    y: places[index][1],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    slot: null,
    paintSlots: mesh.paintColors.map(() => null),
  }));
}

const measureKey = ({ meshId, rotation, scale }: PlateObject) => JSON.stringify([meshId, rotation, scale]);

@Injectable()
export class SliceProjects {
  folder = join(filesFolder(), 'models');
  /** Who is sending a model right now: one at a time per person. */
  private readonly receiving = new Set<number>();
  /** A mesh never changes, so each turn and scale of it is measured once. */
  private readonly measured = new Map<string, Vec3>();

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

  list(printerId: number, userId: number | null): Promise<SliceProjectRow[]> {
    return this.projects.find({
      where: userId === null ? { printerId } : { printerId, userId },
      orderBy: [{ field: 'lastUsedAt', direction: 'desc' }],
      limit: 200,
    });
  }

  /** The project, when it belongs to this printer and `userId` (null: a manager) may see it. */
  async get(printerId: number, projectId: number, userId: number | null): Promise<SliceProjectRow> {
    const project = await this.projects.get(projectId);
    if (!project || project.printerId !== printerId || (userId !== null && project.userId !== userId))
      throw new PrinterFailure('project_missing');
    return project;
  }

  async touch(project: SliceProjectRow): Promise<void> {
    await this.projects.update({ id: project.id }, { lastUsedAt: this.clock() });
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
  private async receive(
    userId: number,
    fileName: string,
    body: Readable,
    store: (meshes: MeshInfo[]) => Promise<SliceProjectRow>,
  ): Promise<SliceProjectRow> {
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

  private async requireRoom(printerId: number, userId: number, scope?: PluginTransactionScope): Promise<void> {
    if ((await this.projects.count({ printerId, userId }, { scope })) >= MAX_PROJECTS_PER_USER)
      throw new PrinterFailure('too_many_projects');
  }

  async create(
    printer: PrinterRow,
    userId: number,
    fileName: string,
    body: Readable,
    volume: BuildVolume,
  ): Promise<SliceProjectRow> {
    await this.requireRoom(printer.id, userId);
    return this.receive(userId, fileName, body, (meshes) => {
      const objects = placeNew(meshes, volume);
      return atomically(this.context.persistence, async (scope) => {
        // Again: other uploads may have finished meanwhile.
        await this.requireRoom(printer.id, userId, scope);
        return this.projects.insert(
          {
            printerId: printer.id,
            userId,
            name: cleanName(basename(fileName, extname(fileName))) || 'model',
            meshes,
            objects,
            choices: DEFAULT_CHOICES,
            lastUsedAt: this.clock(),
          },
          { scope },
        );
      });
    });
  }

  /** The extents of objects along x, y and z as they stand. */
  async extents(objects: readonly PlateObject[]): Promise<Vec3[]> {
    const known = new Map(this.measured);
    const missing = new Map(
      objects.flatMap((object) => (known.has(measureKey(object)) ? [] : [[measureKey(object), object] as const])),
    );
    if (missing.size > 0) {
      const items = [...missing.values()].map(({ meshId, rotation, scale }) => ({ meshId, rotation, scale }));
      const found = await this.heavy('extents', { folder: this.folder, items });
      [...missing.keys()].forEach((key, index) => {
        known.set(key, found[index]);
        this.measured.set(key, found[index]);
      });
      for (const key of [...this.measured.keys()].slice(0, Math.max(0, this.measured.size - MAX_MEASURED)))
        this.measured.delete(key);
    }
    return objects.map((object) => known.get(measureKey(object)) as Vec3);
  }

  /** Adds a model of `userId` to the plate as it is by then, and forgets the models that no object uses any more. */
  addModel(
    project: SliceProjectRow,
    userId: number,
    fileName: string,
    body: Readable,
    volume: BuildVolume,
  ): Promise<SliceProjectRow> {
    return this.receive(userId, fileName, body, async (added) => {
      // Measured before the transaction: it holds up every other write of the plugin.
      const current = await this.projects.get(project.id);
      const extents = new Map<string, Vec3>();
      const objectsNow = (current?.objects ?? []) as PlateObject[];
      (await this.extents(objectsNow)).forEach((extent, index) => extents.set(measureKey(objectsNow[index]), extent));
      return atomically(this.context.persistence, async (scope) => {
        const row = await this.projects.get(project.id, { scope });
        if (!row) throw new PrinterFailure('project_missing');
        const standing = row.objects as PlateObject[];
        const stored = row.meshes as MeshInfo[];
        const kept = stored.filter((mesh) => standing.some((object) => object.meshId === mesh.id));
        const occupied = standing.map((object) => {
          // Turned or scaled in this moment: as large as the model it is of.
          const extent = extents.get(measureKey(object)) ?? kept.find((mesh) => mesh.id === object.meshId)?.size;
          return around([object.x, object.y], [extent?.[0] ?? 0, extent?.[1] ?? 0]);
        });
        const meshes = [...kept, ...added];
        const objects = checkedObjects([...standing, ...placeNew(added, volume, occupied)], meshes);
        const next = { objects, meshes, lastUsedAt: this.clock() };
        await this.projects.update({ id: row.id }, next, { scope });
        scope.afterCommit(() => this.release(stored.filter((mesh) => !kept.includes(mesh))));
        return { ...row, ...next };
      });
    });
  }

  /** Changes what the request names, checked against the project as it is by then: a model may be added meanwhile. */
  update({ id }: SliceProjectRow, patch: ProjectPatch, limits: PrinterLimits): Promise<SliceProjectRow> {
    return atomically(this.context.persistence, async (scope) => {
      const project = await this.projects.get(id, { scope });
      if (!project) throw new PrinterFailure('project_missing');
      const next = { ...this.checkedPatch(project, patch, limits), lastUsedAt: this.clock() };
      await this.projects.update({ id }, next, { scope });
      return { ...project, ...next };
    });
  }

  private checkedPatch(project: SliceProjectRow, patch: ProjectPatch, limits: PrinterLimits) {
    const choices = patch.choices === undefined ? undefined : checkedChoices(patch.choices);
    if (choices) {
      // Only what is new or changed: a value stored before the printer's profiles changed must not block other edits.
      const stored = (project.choices as SliceChoices).advanced;
      const changed = Object.entries(choices.advanced).filter(([key, value]) => stored[key] !== value);
      const refused = invalidOption(Object.fromEntries(changed), limits);
      if (refused) throw new PrinterFailure('invalid_option', { key: refused });
    }
    const name = cleanName(patch.name);
    return {
      ...(name ? { name } : {}),
      ...(patch.objects === undefined ? {} : { objects: checkedObjects(patch.objects, project.meshes as MeshInfo[]) }),
      ...(choices ? { choices } : {}),
    };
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

  /** The row (its jobs go with it) and the models. */
  async remove(project: SliceProjectRow): Promise<void> {
    await this.projects.delete({ id: project.id });
    await this.removeMeshes(project.meshes as MeshInfo[]);
  }

  async ofPrinter(printerId: number): Promise<SliceProjectRow[]> {
    return this.projects.find({ where: { printerId } });
  }

  /** In the order of their ids, after `after`. */
  batch(after: number, limit: number): Promise<SliceProjectRow[]> {
    return this.projects.find({ where: { id: { gt: after } }, orderBy: [{ field: 'id' }], limit });
  }

  /** Projects nobody opened or sliced since `before`. */
  stale(before: Date): Promise<SliceProjectRow[]> {
    return this.projects.find({ where: { lastUsedAt: { lt: before } }, limit: 200 });
  }
}
