// 3MF as CAD programs, Bambu Studio, OrcaSlicer and PrusaSlicer write it. Kept: the meshes where the file puts them
// (one object per build item), painted colours and the extruder of objects and parts, and simple colour groups.
import { readZipEntries, ZipLimitError } from '../../files/zip';
import { MeshBuilder } from './mesh';
import { decodePaint, eachState, encodePaint, mapStates, type PaintNode } from './paint';
import { readFilamentColours, readObjectConfig, type ObjectConfig } from './threemf-config';
import { ModelError, type ModelLimits, type SourceMesh } from './types';
import { tags, type Tag } from './xml';

/** Extruder colours a file without colour settings is shown with. */
const FALLBACK = ['#C9CDD3', '#E4572E', '#2E86DE', '#F5B700', '#27AE60', '#8E44AD', '#111111', '#F2F2F2'];
const HEX = /^#[0-9a-f]{6}/i;
const MAX_DEPTH = 8;
const UNITS: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
};

interface Triangle {
  v: [number, number, number];
  paint: string | null;
  /** Standard 3MF: the property group and index of the triangle. */
  pid: string | null;
  index: number | null;
  gradient: boolean;
}

interface ObjectNode {
  name: string | null;
  vertices: number[];
  triangles: Triangle[];
  components: { path: string; id: string; matrix: number[] }[];
  pid: string | null;
  pindex: number | null;
  skip: boolean;
}

interface ModelFile {
  unit: number;
  objects: Map<string, ObjectNode>;
  items: { id: string; matrix: number[] }[];
  /** Colours of the colour groups and base materials, by resource id. */
  groups: Map<string, string[]>;
  dropped: boolean;
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

function matrix(text: string | undefined): number[] {
  if (!text) return IDENTITY;
  const values = text.trim().split(/\s+/).map(Number);
  if (values.length !== 12 || !values.every(Number.isFinite)) throw new ModelError('model_unreadable');
  return values;
}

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

const integer = (value: string | undefined): number | null => (value === undefined ? null : Number(value));

function readTriangle({ attributes }: Tag): Triangle {
  const { v1, v2, v3, p1, p2, p3 } = attributes;
  return {
    v: [Number(v1), Number(v2), Number(v3)],
    paint: attributes['paint_color'] ?? attributes['slic3rpe:mmu_segmentation'] ?? null,
    pid: attributes['pid'] ?? null,
    index: integer(p1),
    gradient: (p2 !== undefined && p2 !== p1) || (p3 !== undefined && p3 !== p1),
  };
}

export function parseModelXml(xml: string): ModelFile {
  const file: ModelFile = { unit: 1, objects: new Map(), items: [], groups: new Map(), dropped: false };
  let object: ObjectNode | null = null;
  let group: string[] | null = null;
  for (const tag of tags(xml)) {
    const local = tag.name.slice(tag.name.indexOf(':') + 1);
    const { attributes } = tag;
    if (tag.closing) {
      if (local === 'object') object = null;
      if (local === 'colorgroup' || local === 'basematerials') group = null;
      continue;
    }
    if (local === 'vertex')
      object?.vertices.push(Number(attributes['x']), Number(attributes['y']), Number(attributes['z']));
    else if (local === 'triangle') object?.triangles.push(readTriangle(tag));
    else if (local === 'model') file.unit = UNITS[attributes['unit'] ?? 'millimeter'] ?? 1;
    else if (local === 'object') {
      object = {
        name: attributes['name'] ?? null,
        vertices: [],
        triangles: [],
        components: [],
        pid: attributes['pid'] ?? null,
        pindex: integer(attributes['pindex']),
        skip: attributes['type'] === 'support' || attributes['type'] === 'solidsupport',
      };
      file.objects.set(attributes['id'], object);
    } else if (local === 'component')
      object?.components.push({
        path: attributes['p:path'] ?? '',
        id: attributes['objectid'],
        matrix: matrix(attributes['transform']),
      });
    else if (local === 'item' && attributes['printable'] !== '0')
      file.items.push({ id: attributes['objectid'], matrix: matrix(attributes['transform']) });
    else if (local === 'colorgroup' || local === 'basematerials') {
      group = [];
      file.groups.set(attributes['id'], group);
    } else if ((local === 'color' || local === 'base') && group)
      group.push(attributes['color'] ?? attributes['displaycolor'] ?? '');
    else if (local === 'texture2d') file.dropped = true;
  }
  return file;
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
  root: string;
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

/** One object built from its parts, with a colour key per triangle; keys become colour states at the end. */
function build(parts: Part[], unit: number, groups: Map<string, string[]>, limits: ModelLimits) {
  const builder = new MeshBuilder(limits);
  /** `e3` is extruder 3, `#RRGGBB` a colour of a colour group. */
  const faces: { base: string; paint: PaintNode | null }[] = [];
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
    // A mirroring transform turns the triangles inside out.
    const mirrored =
      m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]) < 0;
    for (let t = 0; t < object.triangles.length; t++) {
      const triangle = object.triangles[t];
      const volume = part.volumes.find((item) => t >= item.first && t <= item.last);
      if (volume?.skip) continue;
      const [a, b, c] = triangle.v.map(corner);
      builder.triangle(a, mirrored ? c : b, mirrored ? b : c);
      const group = groups.get(triangle.pid ?? object.pid ?? '');
      const colour = group?.[triangle.index ?? object.pindex ?? 0];
      if (triangle.gradient && group) dropped = true;
      const base =
        colour && HEX.test(colour) ? colour.slice(0, 7).toUpperCase() : `e${volume?.extruder ?? part.extruder ?? 1}`;
      let paint = triangle.paint ? decodePaint(triangle.paint) : null;
      if (triangle.paint && !paint) dropped = true;
      // Mirroring would move the painted parts of a triangle; keep only a colour the whole triangle has.
      if (paint && mirrored && !('state' in paint)) {
        paint = null;
        dropped = true;
      }
      faces.push({ base, paint });
    }
  }
  return { builder, faces, dropped };
}

/** Turns colour keys into the object's colour and paint states. */
function colourise(
  faces: { base: string; paint: PaintNode | null }[],
  extruderColours: string[],
  main: string,
  /** The objects of the file use different extruders: then each has a colour of its own, named or not. */
  several: boolean,
) {
  const colourOf = (key: string): string =>
    key.startsWith('#')
      ? key
      : extruderColours[Number(key.slice(1)) - 1] || FALLBACK[(Number(key.slice(1)) - 1) % FALLBACK.length];
  const keyOf = (state: number, base: string) => (state === 0 ? base : `e${state}`);
  const used = new Set<string>();
  for (const { base, paint } of faces)
    if (paint) eachState(paint, (state) => used.add(keyOf(state, base)));
    else used.add(base);
  const mainKey = used.has(main) ? main : (used.values().next().value as string);
  const others = [...used].filter((key) => key !== mainKey).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const state = (key: string) => (key === mainKey ? 0 : others.indexOf(key) + 1);
  const painted = others.length > 0;
  const paint = painted
    ? faces.map(({ base, paint: tree }) => {
        const node = mapStates(tree ?? { state: 0 }, (value) => state(keyOf(value, base)));
        return 'state' in node && node.state === 0 ? null : encodePaint(node);
      })
    : null;
  const known = painted || several || mainKey.startsWith('#') || !!extruderColours[Number(mainKey.slice(1)) - 1];
  return { color: known ? colourOf(mainKey) : null, paintColors: others.map(colourOf), paint };
}

export async function parse3mfModel(path: string, name: string, limits: ModelLimits): Promise<SourceMesh[]> {
  let gcode = false;
  const entries = await readZipEntries(
    path,
    (entry) => {
      if (/^Metadata\/plate_\d+\.gcode$/.test(entry)) gcode = true;
      return /\.(model|config)$/i.test(entry);
    },
    { maxEntryBytes: limits.maxUnpackedBytes, maxTotalBytes: limits.maxUnpackedBytes },
  ).catch((error: unknown) => {
    throw new ModelError(error instanceof ZipLimitError ? 'model_too_large' : 'model_unreadable');
  });
  if (gcode) throw new ModelError('model_sliced');
  const text = (entry: string) => entries.get(entry)?.toString('utf8') ?? null;
  const files = new Map<string, ModelFile>();
  for (const [entry, data] of entries)
    if (entry.toLowerCase().endsWith('.model')) files.set(entry, parseModelXml(data.toString('utf8')));
  const rootName = files.has('3D/3dmodel.model') ? '3D/3dmodel.model' : [...files.keys()][0];
  const root = files.get(rootName);
  if (!root) throw new ModelError('model_unreadable');

  const config = readObjectConfig(
    text('Metadata/model_settings.config') ?? text('Metadata/Slic3r_PE_model.config') ?? '',
  );
  const colours = readFilamentColours(text('Metadata/project_settings.config'), text('Metadata/Slic3r_PE.config'));
  const groups = new Map<string, string[]>();
  for (const file of files.values()) for (const [id, group] of file.groups) groups.set(id, group);

  const several = new Set(root.items.map((item) => config.get(item.id)?.extruder ?? 1)).size > 1;
  const meshes: SourceMesh[] = [];
  let triangles = 0;
  for (const [number, item] of root.items.entries()) {
    const object = config.get(item.id);
    const parts: Part[] = [];
    const sources = { files, root: rootName };
    collect(sources, rootName, item.id, item.matrix, object, object?.extruder ?? 1, parts);
    if (parts.length === 0) continue;
    const { builder, faces, dropped } = build(parts, root.unit, groups, {
      ...limits,
      maxTriangles: limits.maxTriangles - triangles,
    });
    const { positions, indices } = builder.build();
    triangles += indices.length / 3;
    const label = object?.name ?? root.objects.get(item.id)?.name;
    meshes.push({
      name: (label || (root.items.length > 1 ? `${name} ${number + 1}` : name)).slice(0, 200),
      positions,
      indices,
      ...colourise(faces, colours, `e${object?.extruder ?? 1}`, several),
      colorsDropped: dropped || [...files.values()].some((file) => file.dropped),
    });
  }
  if (meshes.length === 0) throw new ModelError('model_empty');
  return meshes;
}
