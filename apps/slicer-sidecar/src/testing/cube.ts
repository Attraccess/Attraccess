// A plate of 20 mm cubes, written the way the plugin writes one (its backend/slicer/plate-3mf.ts): a plain 3MF with
// the vertices where they are printed, and each object's extruder in Metadata/model_settings.config.
import { writeZip } from '@attraccess/slicer-contract';

export interface Cube {
  /** The corner nearest to the origin of the plate. */
  x: number;
  y: number;
  /** Filament number, from 1. */
  extruder: number;
}

export const CUBE_SIZE = 20;

const XML = '<?xml version="1.0" encoding="UTF-8"?>';
const QUADS = [
  [0, 1, 3, 2],
  [4, 6, 7, 5],
  [0, 4, 5, 1],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 5, 7, 3],
];
const TRIANGLES = QUADS.flatMap(([a, b, c, d]) => [
  [a, b, c],
  [a, c, d],
])
  .map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`)
  .join('');

function objectXml({ x, y }: Cube, id: number): string {
  const ends = [0, CUBE_SIZE];
  const vertices = ends
    .flatMap((a) => ends.flatMap((b) => ends.map((c) => `<vertex x="${x + a}" y="${y + b}" z="${c}"/>`)))
    .join('');
  return `<object id="${id}" type="model" name="Cube ${id}"><mesh><vertices>${vertices}</vertices><triangles>${TRIANGLES}</triangles></mesh></object>`;
}

export function cubePlate(cubes: readonly Cube[] = [{ x: 80, y: 80, extruder: 1 }]): Buffer {
  const objects = cubes.map((cube, index) => objectXml(cube, index + 1)).join('');
  const items = cubes.map((_, index) => `<item objectid="${index + 1}"/>`).join('');
  const settings = cubes
    .map(
      ({ extruder }, index) =>
        `<object id="${index + 1}"><metadata key="name" value="Cube ${index + 1}"/><metadata key="extruder" value="${extruder}"/></object>`,
    )
    .join('');
  return writeZip([
    {
      name: '[Content_Types].xml',
      data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
    },
    {
      name: '3D/3dmodel.model',
      data: `${XML}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${objects}</resources><build>${items}</build></model>`,
    },
    { name: 'Metadata/model_settings.config', data: `${XML}<config>${settings}</config>` },
  ]);
}
