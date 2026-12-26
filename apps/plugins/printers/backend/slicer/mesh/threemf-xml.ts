// The 3MF core and materials: objects, how they are put together, and colour groups, as one `.model` file lists them.
import type { ModelBudget } from './budget';
import { ModelError } from './types';
import { tags } from './xml';

const UNITS: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
};

export interface Triangle {
  v: [number, number, number];
  paint: string | null;
  /** Standard 3MF: the property group and index of the triangle. */
  pid: string | null;
  index: number | null;
  gradient: boolean;
}

export interface ObjectNode {
  name: string | null;
  vertices: number[];
  triangles: Triangle[];
  components: { path: string; id: string; matrix: number[] }[];
  pid: string | null;
  pindex: number | null;
  skip: boolean;
}

export interface ModelFile {
  unit: number;
  objects: Map<string, ObjectNode>;
  items: { id: string; matrix: number[] }[];
  /** Colours of the colour groups and base materials, by resource id. */
  groups: Map<string, string[]>;
  dropped: boolean;
}

type Attributes = Record<string, string>;

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

function matrix(text: string | undefined): number[] {
  if (!text) return IDENTITY;
  const values = text.trim().split(/\s+/).map(Number);
  if (values.length !== 12 || !values.every(Number.isFinite)) throw new ModelError('model_unreadable');
  return values;
}

const integer = (value: string | undefined): number | null => (value === undefined ? null : Number(value));

function triangle(attributes: Attributes): Triangle {
  const { v1, v2, v3, p1, p2, p3 } = attributes;
  return {
    v: [Number(v1), Number(v2), Number(v3)],
    paint: attributes['paint_color'] ?? attributes['slic3rpe:mmu_segmentation'] ?? null,
    pid: attributes['pid'] ?? null,
    index: integer(p1),
    gradient: (p2 !== undefined && p2 !== p1) || (p3 !== undefined && p3 !== p1),
  };
}

class ModelReader {
  readonly file: ModelFile = { unit: 1, objects: new Map(), items: [], groups: new Map(), dropped: false };
  private object: ObjectNode | null = null;
  private group: string[] | null = null;

  constructor(private readonly budget: ModelBudget) {}

  private readonly onOpen: Record<string, (attributes: Attributes) => void> = {
    vertex: (attributes) => {
      this.budget.use('vertices');
      this.object?.vertices.push(Number(attributes['x']), Number(attributes['y']), Number(attributes['z']));
    },
    triangle: (attributes) => {
      this.budget.use('triangles');
      this.object?.triangles.push(triangle(attributes));
    },
    model: (attributes) => {
      this.file.unit = UNITS[attributes['unit'] ?? 'millimeter'] ?? 1;
    },
    object: (attributes) => {
      this.object = {
        name: attributes['name'] ?? null,
        vertices: [],
        triangles: [],
        components: [],
        pid: attributes['pid'] ?? null,
        pindex: integer(attributes['pindex']),
        skip: attributes['type'] === 'support' || attributes['type'] === 'solidsupport',
      };
      this.file.objects.set(attributes['id'], this.object);
    },
    component: (attributes) => {
      this.object?.components.push({
        path: attributes['p:path'] ?? '',
        id: attributes['objectid'],
        matrix: matrix(attributes['transform']),
      });
    },
    item: (attributes) => {
      if (attributes['printable'] === '0') return;
      this.file.items.push({ id: attributes['objectid'], matrix: matrix(attributes['transform']) });
    },
    colorgroup: (attributes) => this.openGroup(attributes),
    basematerials: (attributes) => this.openGroup(attributes),
    color: (attributes) => this.colour(attributes),
    base: (attributes) => this.colour(attributes),
    // Colours of these kinds are not read.
    texture2d: () => (this.file.dropped = true),
    multiproperties: () => (this.file.dropped = true),
  };

  private readonly onClose: Record<string, () => void> = {
    object: () => (this.object = null),
    colorgroup: () => (this.group = null),
    basematerials: () => (this.group = null),
  };

  private openGroup(attributes: Attributes): void {
    this.group = [];
    this.file.groups.set(attributes['id'], this.group);
  }

  private colour(attributes: Attributes): void {
    this.group?.push(attributes['color'] ?? attributes['displaycolor'] ?? '');
  }

  read(xml: string): ModelFile {
    for (const { name, attributes, closing } of tags(xml)) {
      const local = name.slice(name.indexOf(':') + 1);
      if (closing) this.onClose[local]?.();
      else this.onOpen[local]?.(attributes);
    }
    return this.file;
  }
}

export const parseModelXml = (xml: string, budget: ModelBudget): ModelFile => new ModelReader(budget).read(xml);
