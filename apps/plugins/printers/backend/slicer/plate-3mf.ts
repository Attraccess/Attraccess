// The plate the sidecar slices: a plain 3MF (not a "Bambu project", so OrcaSlicer keeps every position and takes the
// settings it is given), with the objects where they stand, their extruder and their paint.
import { writeZip } from '@attraccess/slicer-contract';
import { placedPositions } from '../../shared/slicer/geometry';
import type { Placement } from '../../shared/slicer/types';
import { decodePaint, encodePaint, mapStates } from './mesh/paint';
import type { SourceMesh } from './mesh/types';

export interface PlateEntry {
  mesh: SourceMesh;
  placement: Placement;
  name: string;
  /** Extruder (filament number, from 1) of the object's own colour. */
  extruder: number;
  /** Extruder per painted colour of the mesh. */
  paintExtruders: number[];
}

const escape = (text: string) =>
  text.replace(/[<>&"]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[char] as string);

const number = (value: number) => String(Math.round(value * 10000) / 10000);

/** The paint of one triangle with colour states turned into extruders. */
function paintOf(paint: string | null, entry: PlateEntry): string | null {
  const tree = paint ? decodePaint(paint) : null;
  if (!tree) return null;
  const node = mapStates(tree, (state) => (state === 0 ? entry.extruder : (entry.paintExtruders[state - 1] ?? 1)));
  return 'state' in node && node.state === entry.extruder ? null : encodePaint(node);
}

function objectXml(entry: PlateEntry, id: number): string {
  const positions = placedPositions(entry.mesh.positions, entry.placement);
  const vertices: string[] = [];
  for (let i = 0; i < positions.length; i += 3)
    vertices.push(
      `<vertex x="${number(positions[i])}" y="${number(positions[i + 1])}" z="${number(positions[i + 2])}"/>`,
    );
  const triangles: string[] = [];
  const { indices } = entry.mesh;
  for (let t = 0; t < indices.length / 3; t++) {
    const paint = paintOf(entry.mesh.paint?.[t] ?? null, entry);
    triangles.push(
      `<triangle v1="${indices[t * 3]}" v2="${indices[t * 3 + 1]}" v3="${indices[t * 3 + 2]}"${
        paint ? ` paint_color="${paint}"` : ''
      }/>`,
    );
  }
  return `<object id="${id}" type="model" name="${escape(entry.name)}"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`;
}

const XML = '<?xml version="1.0" encoding="UTF-8"?>';

export function writePlate(entries: readonly PlateEntry[]): Buffer {
  const ids = entries.map((_, index) => index + 1);
  const model = `${XML}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${entries
    .map((entry, index) => objectXml(entry, ids[index]))
    .join('')}</resources><build>${ids.map((id) => `<item objectid="${id}"/>`).join('')}</build></model>`;
  const settings = `${XML}<config>${entries
    .map(
      (entry, index) =>
        `<object id="${ids[index]}"><metadata key="name" value="${escape(entry.name)}"/><metadata key="extruder" value="${entry.extruder}"/></object>`,
    )
    .join('')}</config>`;
  return writeZip([
    {
      name: '[Content_Types].xml',
      data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
    },
    { name: '3D/3dmodel.model', data: model },
    { name: 'Metadata/model_settings.config', data: settings },
  ]);
}
