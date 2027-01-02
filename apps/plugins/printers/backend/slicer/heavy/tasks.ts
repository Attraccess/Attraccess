// What takes long or much memory: reading models, writing the plate, reading sliced files. It runs in a worker (see
// run.ts), so everything goes in and out as plain data and files.
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { boundsOf, turned, type Rect } from '../../../shared/slicer/geometry';
import type { MeshInfo, Placement, Vec3 } from '../../../shared/slicer/types';
import { readZipEntries } from '../../files/zip';
import { displayMesh } from '../mesh/display';
import { deserializeMesh, serializeMesh, sizeOf } from '../mesh/mesh';
import { parseModel } from '../mesh/parse';
import type { ModelLimits, SourceMesh } from '../mesh/types';
import { writePlate, type PlateEntry } from '../plate-3mf';
import { readToolpath, serializeToolpath } from '../toolpath';
import { reduced } from '../toolpath-reduce';

/** The part of the plate a mesh file and its place stand for. */
export type StoredEntry = Omit<PlateEntry, 'mesh'> & { meshId: string };

export interface ToolpathResult {
  tower: Rect | null;
  wasteShare: number;
  layers: number;
}

/** The ids are our own UUIDs; `basename` keeps any other value inside the folder. */
export const meshFile = (folder: string, id: string) => join(folder, basename(`${id}.mesh`));
const loadMesh = async (folder: string, id: string) => deserializeMesh(await readFile(meshFile(folder, id)));

const PLATE_GCODE = 'Metadata/plate_1.gcode';

/** Each mesh is read once, and only the one in use is kept. */
async function eachMesh<T extends { meshId: string }>(
  folder: string,
  items: readonly T[],
  visit: (mesh: SourceMesh, item: T, index: number) => void,
): Promise<void> {
  for (const id of new Set(items.map((item) => item.meshId))) {
    const mesh = await loadMesh(folder, id);
    items.forEach((item, index) => item.meshId === id && visit(mesh, item, index));
  }
}

export const HEAVY_TASKS = {
  /** Reads an uploaded model and stores its objects. */
  async parse(input: { path: string; fileName: string; folder: string; limits: ModelLimits; maxObjects: number }) {
    const meshes = await parseModel(input.path, input.fileName, input.limits, input.maxObjects);
    const stored: MeshInfo[] = [];
    for (const mesh of meshes) {
      const { name, color, paintColors, colorsDropped } = mesh;
      const id = randomUUID();
      const data = serializeMesh(mesh);
      await writeFile(meshFile(input.folder, id), data);
      const triangles = mesh.indices.length / 3;
      const size = sizeOf(mesh.positions);
      stored.push({ id, name, triangles, size, color, paintColors, colorsDropped, bytes: data.byteLength });
    }
    return stored;
  },

  /** The extents of meshes as they are turned and scaled. */
  async extents({
    folder,
    items,
  }: {
    folder: string;
    items: (Pick<Placement, 'rotation' | 'scale'> & { meshId: string })[];
  }) {
    const extents: Vec3[] = [];
    await eachMesh(folder, items, (mesh, { rotation, scale }, index) => {
      const { min, max } = boundsOf(turned(mesh.positions, { x: 0, y: 0, rotation, scale }));
      extents[index] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    });
    return extents;
  },

  async display({ folder, meshId }: { folder: string; meshId: string }): Promise<Uint8Array> {
    return displayMesh(await loadMesh(folder, meshId));
  },

  async plate({ folder, entries }: { folder: string; entries: StoredEntry[] }): Promise<Uint8Array> {
    const whole: PlateEntry[] = [];
    await eachMesh(folder, entries, (mesh, { meshId: _, ...entry }, index) => {
      whole[index] = { ...entry, mesh };
    });
    return writePlate(whole);
  },

  /** Reads a sliced file and stores its preview in the asked for sizes. */
  async toolpath(input: {
    file: string;
    zipped: boolean;
    maxBytes: number;
    previews: { path: string; maxSegments: number }[];
  }): Promise<ToolpathResult> {
    const limits = { maxEntryBytes: input.maxBytes, maxTotalBytes: input.maxBytes };
    const gcode = input.zipped
      ? (await readZipEntries(input.file, (entry) => entry === PLATE_GCODE, limits)).get(PLATE_GCODE)
      : await readFile(input.file);
    if (!gcode) throw new Error('The slicer returned no G-code');
    const { toolpath, tower, wasteShare } = readToolpath(gcode);
    for (const { path, maxSegments } of input.previews)
      await writeFile(path, serializeToolpath(reduced(toolpath, maxSegments)));
    return { tower, wasteShare, layers: toolpath.layers.length };
  },
};

export type HeavyTasks = typeof HEAVY_TASKS;
export type HeavyTask = keyof HeavyTasks;
export type HeavyInput<T extends HeavyTask> = Parameters<HeavyTasks[T]>[0];
export type HeavyResult<T extends HeavyTask> = Awaited<ReturnType<HeavyTasks[T]>>;
