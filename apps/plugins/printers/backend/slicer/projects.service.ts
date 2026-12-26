// Slicing projects: the uploaded models, where they stand and what was chosen. Kept until the person deletes them or
// nobody used them for longer than the slicer settings allow.
import { Inject, Injectable } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  arrange,
  boundsOf,
  footprint,
  freeSpots,
  onBed,
  placedPositions,
  rectOf,
  type Rect,
} from '../../shared/slicer/geometry';
import { invalidOption, type PrinterLimits } from '../../shared/slicer/options';
import {
  DEFAULT_CHOICES,
  QUALITIES,
  STRENGTHS,
  type BuildVolume,
  type MeshInfo,
  type PlateObject,
  type SliceChoices,
} from '../../shared/slicer/types';
import { PLUGIN_CONTEXT, PRINTERS_CLOCK, type Clock } from '../constants';
import { PrinterFailure } from '../control/failure';
import { filesFolder } from '../files/storage-folder';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, SliceProjectRow } from '../storage';
import { MAX_OBJECTS, MAX_PROJECTS_PER_USER, MAX_TRIANGLES, unpackedLimit } from './limits';
import { displayMesh } from './mesh/display';
import { deserializeMesh, serializeMesh, sizeOf } from './mesh/mesh';
import { parseModel } from './mesh/parse';
import { MODEL_EXTENSIONS, ModelError, type SourceMesh } from './mesh/types';
import { SlicerSettings } from './settings.service';

export interface ProjectPatch {
  name?: string;
  objects?: PlateObject[];
  choices?: SliceChoices;
}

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
      name: String(object.name || mesh.name).slice(0, 200),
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
  meshes: readonly SourceMesh[],
  ids: readonly string[],
  volume: BuildVolume,
  occupied: readonly Rect[] = [],
): PlateObject[] {
  const sizes = meshes.map((mesh): [number, number] => {
    const [width, depth] = sizeOf(mesh.positions);
    return [width, depth];
  });
  const rows = occupied.length === 0 ? arrange(sizes, volume) : null;
  const fits = rows?.every(([x, y], index) => {
    const [width, depth] = sizes[index];
    return onBed(
      rectOf([
        [x - width / 2, y - depth / 2],
        [x + width / 2, y + depth / 2],
      ]),
      volume,
    );
  });
  const places = rows && fits ? rows : freeSpots(sizes, volume, occupied);
  return meshes.map((mesh, index) => ({
    id: randomUUID(),
    meshId: ids[index],
    name: mesh.name,
    x: places[index][0],
    y: places[index][1],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
    slot: null,
    paintSlots: mesh.paintColors.map(() => null),
  }));
}

@Injectable()
export class SliceProjects {
  folder = join(filesFolder(), 'models');

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(SlicerSettings) private readonly settings: SlicerSettings,
    @Inject(PRINTERS_CLOCK) private readonly clock: Clock,
  ) {}

  private meshPath(id: string): string {
    // The ids are our own UUIDs; `basename` keeps any other value inside the folder.
    return join(this.folder, basename(`${id}.mesh`));
  }

  list(printerId: number, userId: number | null): Promise<SliceProjectRow[]> {
    return this.store.tables.sliceProjects.find({
      where: userId === null ? { printerId } : { printerId, userId },
      orderBy: [{ field: 'lastUsedAt', direction: 'desc' }],
      limit: 200,
    });
  }

  /** The project, when it belongs to this printer and `userId` (null: a manager) may see it. */
  async get(printerId: number, projectId: number, userId: number | null): Promise<SliceProjectRow> {
    const project = await this.store.tables.sliceProjects.get(projectId);
    if (!project || project.printerId !== printerId || (userId !== null && project.userId !== userId))
      throw new PrinterFailure('project_missing');
    return project;
  }

  async touch(project: SliceProjectRow): Promise<void> {
    await this.store.tables.sliceProjects.update({ id: project.id }, { lastUsedAt: this.clock() });
  }

  /** Reads an upload into meshes and stores them. */
  private async ingest(fileName: string, body: Readable): Promise<{ meshes: SourceMesh[]; info: MeshInfo[] }> {
    const extension = extname(fileName).toLowerCase();
    if (!(MODEL_EXTENSIONS as readonly string[]).includes(extension)) throw new PrinterFailure('file_type');
    const { maxModelMb } = await this.settings.limits();
    await mkdir(this.folder, { recursive: true });
    const temporary = join(this.folder, `${randomUUID()}.part`);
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
        createWriteStream(temporary),
      );
      if (size === 0) throw new PrinterFailure('file_empty');
      const meshes = await parseModel(temporary, fileName, {
        maxTriangles: MAX_TRIANGLES,
        maxUnpackedBytes: unpackedLimit(maxModelMb),
      }).catch((error: unknown) => {
        throw new PrinterFailure(error instanceof ModelError ? error.code : 'model_unreadable');
      });
      if (meshes.length > MAX_OBJECTS) throw new PrinterFailure('model_too_complex');
      const info: MeshInfo[] = [];
      for (const mesh of meshes) {
        const id = randomUUID();
        await writeFile(this.meshPath(id), serializeMesh(mesh));
        info.push({
          id,
          name: mesh.name,
          triangles: mesh.indices.length / 3,
          size: sizeOf(mesh.positions),
          color: mesh.color,
          paintColors: mesh.paintColors,
          colorsDropped: mesh.colorsDropped,
        });
      }
      return { meshes, info };
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async create(
    printer: PrinterRow,
    userId: number,
    fileName: string,
    body: Readable,
    volume: BuildVolume,
  ): Promise<SliceProjectRow> {
    if ((await this.store.tables.sliceProjects.count({ printerId: printer.id, userId })) >= MAX_PROJECTS_PER_USER)
      throw new PrinterFailure('too_many_projects');
    const { meshes, info } = await this.ingest(fileName, body);
    return this.store.tables.sliceProjects.insert({
      printerId: printer.id,
      userId,
      name: basename(fileName, extname(fileName)).slice(0, 200) || 'model',
      meshes: info,
      objects: placeNew(
        meshes,
        info.map((item) => item.id),
        volume,
      ),
      choices: DEFAULT_CHOICES,
      lastUsedAt: this.clock(),
    });
  }

  private async footprints(objects: readonly PlateObject[]): Promise<Rect[]> {
    const meshes = new Map<string, Promise<SourceMesh>>();
    return Promise.all(
      objects.map(async (object) => {
        const mesh = meshes.get(object.meshId) ?? this.load(object.meshId);
        meshes.set(object.meshId, mesh);
        return footprint(boundsOf(placedPositions((await mesh).positions, object)));
      }),
    );
  }

  /** Adds another model to the plate. */
  async addModel(
    project: SliceProjectRow,
    fileName: string,
    body: Readable,
    volume: BuildVolume,
  ): Promise<SliceProjectRow> {
    const standing = await this.footprints(project.objects as PlateObject[]);
    const { meshes, info } = await this.ingest(fileName, body);
    const objects = [
      ...(project.objects as PlateObject[]),
      ...placeNew(
        meshes,
        info.map((item) => item.id),
        volume,
        standing,
      ),
    ];
    const allMeshes = [...(project.meshes as MeshInfo[]), ...info];
    try {
      checkedObjects(objects, allMeshes);
    } catch (error) {
      await Promise.all(info.map((mesh) => rm(this.meshPath(mesh.id), { force: true })));
      throw error;
    }
    await this.store.tables.sliceProjects.update(
      { id: project.id },
      { objects, meshes: allMeshes, lastUsedAt: this.clock() },
    );
    return { ...project, objects, meshes: allMeshes };
  }

  async update(project: SliceProjectRow, patch: ProjectPatch, limits: PrinterLimits): Promise<SliceProjectRow> {
    const meshes = project.meshes as MeshInfo[];
    const choices = patch.choices === undefined ? undefined : checkedChoices(patch.choices);
    if (choices) {
      // Only what is new or changed: a value stored before the printer's profiles changed must not block other edits.
      const stored = (project.choices as SliceChoices).advanced;
      const changed = Object.entries(choices.advanced).filter(([key, value]) => stored[key] !== value);
      const refused = invalidOption(Object.fromEntries(changed), limits);
      if (refused) throw new PrinterFailure('invalid_option', { key: refused });
    }
    const next = {
      name: patch.name?.trim().slice(0, 200) || project.name,
      objects: patch.objects === undefined ? project.objects : checkedObjects(patch.objects, meshes),
      choices: choices ?? project.choices,
      lastUsedAt: this.clock(),
    };
    await this.store.tables.sliceProjects.update({ id: project.id }, next);
    return { ...project, ...next };
  }

  async load(meshId: string): Promise<SourceMesh> {
    const data = await readFile(this.meshPath(meshId)).catch(() => {
      throw new PrinterFailure('model_unreadable');
    });
    return deserializeMesh(data);
  }

  /** The triangles of one mesh of the project, for the editor. */
  async display(project: SliceProjectRow, meshId: string): Promise<Buffer> {
    if (!(project.meshes as MeshInfo[]).some((mesh) => mesh.id === meshId)) throw new PrinterFailure('project_missing');
    return displayMesh(await this.load(meshId));
  }

  private async removeData(project: SliceProjectRow): Promise<void> {
    await Promise.all((project.meshes as MeshInfo[]).map((mesh) => rm(this.meshPath(mesh.id), { force: true }))).catch(
      (error) => this.context.logger.warn?.(`A model file could not be removed: ${error}`),
    );
  }

  /** The row (its jobs go with it) and the models. */
  async remove(project: SliceProjectRow): Promise<void> {
    await this.store.tables.sliceProjects.delete({ id: project.id });
    await this.removeData(project);
  }

  async ofPrinter(printerId: number): Promise<SliceProjectRow[]> {
    return this.store.tables.sliceProjects.find({ where: { printerId } });
  }

  /** In the order of their ids, after `after`. */
  batch(after: number, limit: number): Promise<SliceProjectRow[]> {
    return this.store.tables.sliceProjects.find({ where: { id: { gt: after } }, orderBy: [{ field: 'id' }], limit });
  }

  /** Projects nobody opened or sliced since `before`. */
  stale(before: Date): Promise<SliceProjectRow[]> {
    return this.store.tables.sliceProjects.find({ where: { lastUsedAt: { lt: before } }, limit: 200 });
  }
}
