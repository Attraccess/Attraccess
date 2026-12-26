// 3MF as CAD programs, Bambu Studio, OrcaSlicer and PrusaSlicer write it. Kept: the meshes where the file puts them
// (one object per build item), painted colours and the extruder of objects and parts, and simple colour groups.
import { constants } from 'node:buffer';
import { colorDistance } from '../../../shared/slicer/colors';
import { readZipEntries, ZipLimitError } from '../../files/zip';
import { ModelBudget } from './budget';
import { MeshBuilder } from './mesh';
import { decodePaint, eachState, encodePaint, mapStates, MAX_PAINT_STATE, type PaintNode } from './paint';
import {
  changesColorByLayer,
  readFilamentColours,
  readObjectConfig,
  recolors,
  type ObjectConfig,
} from './threemf-config';
import { parseModelXml, type ModelFile, type ObjectNode } from './threemf-xml';
import { ModelError, type ModelLimits, type SourceMesh } from './types';

/** Extruder colours a file without colour settings is shown with. */
const FALLBACK = ['#C9CDD3', '#E4572E', '#2E86DE', '#F5B700', '#27AE60', '#8E44AD', '#111111', '#F2F2F2'];
const HEX = /^#[0-9a-f]{6}/i;
const MAX_DEPTH = 8;
const COLOR_CHANGES = /^Metadata\/(custom_gcode_per_layer|Prusa_Slicer_custom_gcode_per_print_z)\.xml$/;

/** 3MF writes row vectors: `v' = v * M + t`. `apply(a, b)` is a first, then b. */
function combine(a: number[], b: number[]): number[] {
  const out = new Array<number>(12);
  for (let row = 0; row < 4; row++)
    for (let column = 0; column < 3; column++)
      out[row * 3 + column] =
        a[row * 3] * b[column] +
        a[row * 3 + 1] * b[3 + column] +
        a[row * 3 + 2] * b[6 + column] +
        (row === 3 ? b[9 + column] : 0);
  return out;
}

interface Part {
  object: ObjectNode;
  matrix: number[];
  /** The extruder of this part, from the slicer's settings. */
  extruder: number | null;
  volumes: ObjectConfig['volumes'];
}

interface Sources {
  files: Map<string, ModelFile>;
  budget: ModelBudget;
}

/** The meshes below one object, with the transforms that lead to each. */
function collect(
  sources: Sources,
  path: string,
  id: string,
  transform: number[],
  config: ObjectConfig | undefined,
  extruder: number | null,
  parts: Part[],
  depth = 0,
): void {
  const object = sources.files.get(path)?.objects.get(id);
  sources.budget.use('components');
  if (!object || depth > MAX_DEPTH) throw new ModelError('model_unreadable');
  if (object.skip) return;
  if (object.triangles.length > 0) parts.push({ object, matrix: transform, extruder, volumes: config?.volumes ?? [] });
  for (const component of object.components) {
    const part = config?.parts.get(component.id);
    if (part?.skip) continue;
    const target = component.path ? component.path.replace(/^\//, '') : path;
    collect(
      sources,
      target,
      component.id,
      combine(component.matrix, transform),
      config,
      part?.extruder ?? extruder,
      parts,
      depth + 1,
    );
  }
}

interface Face {
  /** `e3` is extruder 3, `#RRGGBB` a colour of a colour group. */
  base: string;
  paint: PaintNode | null;
}

/** A mirroring transform turns the triangles inside out. */
const mirrors = (m: number[]): boolean =>
  m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]) < 0;

/** The painted colours of a triangle; `lost` when they cannot be kept. */
function readPaint(text: string | null, mirrored: boolean): { paint: PaintNode | null; lost: boolean } {
  if (!text) return { paint: null, lost: false };
  const paint = decodePaint(text);
  // Mirroring would move the painted parts of a triangle; keep only a colour the whole triangle has.
  return !paint || (mirrored && !('state' in paint)) ? { paint: null, lost: true } : { paint, lost: false };
}

/** One object built from its parts, with a colour key per triangle; keys become colour states at the end. */
function build(parts: Part[], unit: number, groups: Map<string, string[]>, limits: ModelLimits, budget: ModelBudget) {
  const builder = new MeshBuilder(limits);
  const faces: Face[] = [];
  let dropped = false;
  for (const part of parts) {
    const { object, matrix: m } = part;
    const { vertices } = object;
    const corner = (index: number) => {
      const x = vertices[index * 3];
      const y = vertices[index * 3 + 1];
      const z = vertices[index * 3 + 2];
      return builder.vertex(
        (x * m[0] + y * m[3] + z * m[6] + m[9]) * unit,
        (x * m[1] + y * m[4] + z * m[7] + m[10]) * unit,
        (x * m[2] + y * m[5] + z * m[8] + m[11]) * unit,
      );
    };
    const mirrored = mirrors(m);
    for (let t = 0; t < object.triangles.length; t++) {
      const triangle = object.triangles[t];
      const volume = part.volumes.find((item) => t >= item.first && t <= item.last);
      if (volume?.skip) continue;
      const [a, b, c] = triangle.v.map(corner);
      builder.triangle(a, mirrored ? c : b, mirrored ? b : c);
      const group = groups.get(triangle.pid ?? object.pid ?? '');
      const colour = group?.[triangle.index ?? object.pindex ?? 0];
      const base =
        colour && HEX.test(colour) ? colour.slice(0, 7).toUpperCase() : `e${volume?.extruder ?? part.extruder ?? 1}`;
      const { paint, lost } = readPaint(triangle.paint, mirrored);
      if (paint) eachState(paint, () => budget.use('paintedParts'));
      if (lost || (triangle.gradient && group)) dropped = true;
      faces.push({ base, paint });
    }
  }
  return { builder, faces, dropped };
}

const keyOf = (state: number, base: string) => (state === 0 ? base : `e${state}`);

/** How many triangles or parts of triangles have each colour key. */
function usedKeys(faces: readonly Face[]): Map<string, number> {
  const used = new Map<string, number>();
  const use = (key: string) => used.set(key, (used.get(key) ?? 0) + 1);
  for (const { base, paint } of faces)
    if (paint) eachState(paint, (state) => use(keyOf(state, base)));
    else use(base);
  return used;
}

/** Turns colour keys into the object's colour and paint states. */
function colourise(
  faces: readonly Face[],
  extruderColours: string[],
  main: string,
  /** The objects of the file use different extruders: then each has a colour of its own, named or not. */
  several: boolean,
) {
  const colourOf = (key: string): string =>
    key.startsWith('#')
      ? key
      : extruderColours[Number(key.slice(1)) - 1] || FALLBACK[(Number(key.slice(1)) - 1) % FALLBACK.length];
  const used = usedKeys(faces);
  const mainKey = used.has(main) ? main : (used.keys().next().value as string);
  const painted = [...used.keys()].filter((key) => key !== mainKey);
  // Paint names only so many colours: the least used ones become the one that looks most alike.
  const kept = painted.sort((a, b) => (used.get(b) ?? 0) - (used.get(a) ?? 0)).slice(0, MAX_PAINT_STATE);
  const others = kept.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const states = new Map([mainKey, ...others].map((key, index) => [key, index]));
  const alike = (key: string) =>
    [mainKey, ...others].reduce((best, other) =>
      colorDistance(colourOf(other), colourOf(key)) < colorDistance(colourOf(best), colourOf(key)) ? other : best,
    );
  for (const key of used.keys()) if (!states.has(key)) states.set(key, states.get(alike(key)) as number);
  const paint =
    others.length > 0
      ? faces.map(({ base, paint: tree }) => {
          const node = mapStates(tree ?? { state: 0 }, (value) => states.get(keyOf(value, base)) as number);
          return 'state' in node && node.state === 0 ? null : encodePaint(node);
        })
      : null;
  const known =
    others.length > 0 || several || mainKey.startsWith('#') || !!extruderColours[Number(mainKey.slice(1)) - 1];
  return {
    color: known ? colourOf(mainKey) : null,
    paintColors: others.map(colourOf),
    paint,
    merged: painted.length > MAX_PAINT_STATE,
  };
}

/** The entries that count, as text by name. */
async function readTexts(path: string, limits: ModelLimits): Promise<Map<string, string>> {
  let gcode = false;
  const entries = await readZipEntries(
    path,
    (entry) => {
      if (/^Metadata\/plate_\d+\.gcode$/.test(entry)) gcode = true;
      return /\.(model|config)$/i.test(entry) || COLOR_CHANGES.test(entry);
    },
    {
      maxEntryBytes: Math.min(limits.maxUnpackedBytes, constants.MAX_STRING_LENGTH),
      maxTotalBytes: limits.maxUnpackedBytes,
    },
  ).catch((error: unknown) => {
    throw new ModelError(error instanceof ZipLimitError ? 'model_too_large' : 'model_unreadable');
  });
  if (gcode) throw new ModelError('model_sliced');
  const texts = new Map<string, string>();
  for (const [entry, data] of entries) texts.set(entry, data.toString('utf8'));
  return texts;
}

export async function parse3mfModel(path: string, name: string, limits: ModelLimits): Promise<SourceMesh[]> {
  const texts = await readTexts(path, limits);
  const text = (entry: string) => texts.get(entry) ?? null;
  const budget = new ModelBudget(limits);
  const files = new Map<string, ModelFile>();
  for (const [entry, xml] of texts)
    if (entry.toLowerCase().endsWith('.model')) files.set(entry, parseModelXml(xml, budget));
  const rootName = files.has('3D/3dmodel.model') ? '3D/3dmodel.model' : [...files.keys()][0];
  const root = files.get(rootName);
  if (!root) throw new ModelError('model_unreadable');

  const config = readObjectConfig(
    text('Metadata/model_settings.config') ?? text('Metadata/Slic3r_PE_model.config') ?? '',
  );
  const colours = readFilamentColours(text('Metadata/project_settings.config'), text('Metadata/Slic3r_PE.config'));
  const groups = new Map<string, string[]>();
  for (const file of files.values()) for (const [id, group] of file.groups) groups.set(id, group);
  const droppedInFile =
    [...files.values()].some((file) => file.dropped) ||
    [...texts].some(([entry, xml]) => COLOR_CHANGES.test(entry) && changesColorByLayer(xml));

  const several = new Set(root.items.map((item) => config.get(item.id)?.extruder ?? 1)).size > 1;
  const meshes: SourceMesh[] = [];
  let triangles = 0;
  for (const [number, item] of root.items.entries()) {
    const object = config.get(item.id);
    const parts: Part[] = [];
    collect({ files, budget }, rootName, item.id, item.matrix, object, object?.extruder ?? 1, parts);
    if (parts.length === 0) continue;
    const left = { ...limits, maxTriangles: limits.maxTriangles - triangles };
    const { builder, faces, dropped } = build(parts, root.unit, groups, left, budget);
    const { positions, indices } = builder.build();
    triangles += indices.length / 3;
    const label = object?.name ?? root.objects.get(item.id)?.name;
    const { merged, ...colors } = colourise(faces, colours, `e${object?.extruder ?? 1}`, several);
    meshes.push({
      name: (label || (root.items.length > 1 ? `${name} ${number + 1}` : name)).slice(0, 200),
      positions,
      indices,
      ...colors,
      colorsDropped: dropped || merged || droppedInFile || (!!object && recolors(object)),
    });
  }
  if (meshes.length === 0) throw new ModelError('model_empty');
  return meshes;
}
