import { zipSync } from 'fflate';
import { buildThreeMf } from './threemf';
import { boundingBox, type Mesh } from './stl';
import { BODY_COLOR, LETTER_COLOR, triggerDownload, type MeshFormat } from './download';
import { effectivePlugConfig, toScadDefines, type PlugConfig } from './smartPlugConfig';
import type { PlugRender } from './usePlugRender';

/**
 * File name (without extension) naming the device, the cable and every dimension that shapes
 * the model, so prints of different configurations can be told apart.
 */
export function plugFileSlug(config: PlugConfig): string {
  const c = effectivePlugConfig(config);
  return [
    'attraccess-smart-plug-cover',
    c.device,
    c.cable,
    `clearance-${c.deviceExtraDiameter}mm`,
    `opening-${c.cordOpeningDiameter}mm`,
    `height-${c.heightAbovePlug}mm`,
    `cutout-${c.cableCutoutHeight}mm`,
  ]
    .join('-')
    .replace(/_/g, '-');
}

/**
 * Writes every configured value into the `.scad` source's parameter defaults, so the downloaded
 * file reproduces the preview. Throws if an assignment is missing rather than silently handing
 * out a file with the built-in defaults; `plugDownload.spec.ts` pins the shipped source.
 */
export function plugScadSource(source: string, config: PlugConfig): string {
  return Object.entries(toScadDefines(config)).reduce((result, [name, value]) => {
    const pattern = new RegExp(`^${name}\\s*=.*$`, 'm');
    if (!pattern.test(result)) throw new Error(`Could not find the ${name} assignment in the .scad source`);
    return result.replace(pattern, () => `${name} = ${value};`);
  }, source);
}

/** Gap between body and cover on the build plate, in mm. */
const PLATE_GAP = 10;
/** Distance of both parts from the plate's corner, in mm. */
const PLATE_MARGIN = 10;

/**
 * Build-plate positions for body and cover: both standing on z = 0 in the plate's positive
 * quadrant (slicers such as Bambu Studio put a 3MF's origin at the plate corner and refuse parts
 * that hang off it), the cover beside the body and upside down. The meshes come out of OpenSCAD
 * assembled around the z axis, with the cover inside the body's bore, so without this the parts
 * would overlap and stick out past the plate's edge. Upside down, the cover's flat top ring lies
 * on the plate; the right way up, the ring's underside would be a ceiling over the cavity that
 * needs supports inside it.
 */
export function plateOffsets(body: Mesh, cover: Mesh): [[number, number, number], [number, number, number]] {
  const b = boundingBox(body);
  const c = boundingBox(cover);
  return [
    [PLATE_MARGIN - b.min[0], PLATE_MARGIN - b.min[1], -b.min[2]],
    // Flipped 180° about X, y and z change sign: the cover's top (max z) lands on the plate and
    // its max y becomes its lowest y.
    [PLATE_MARGIN + b.max[0] - b.min[0] + PLATE_GAP - c.min[0], PLATE_MARGIN + c.max[1], c.max[2]],
  ];
}

/** Body and cover as two STLs in a ZIP, or as two objects side by side in one 3MF. */
export function buildPlugFile(render: PlugRender, format: MeshFormat): Uint8Array<ArrayBuffer> {
  if (format === 'stl') {
    return zipSync({ 'body.stl': new Uint8Array(render.bodyStl), 'cover.stl': new Uint8Array(render.coverStl) });
  }
  const [bodyOffset, coverOffset] = plateOffsets(render.body, render.cover);
  return buildThreeMf([
    { name: 'Body', color: BODY_COLOR, mesh: render.body, offset: bodyOffset },
    { name: 'Cover', color: LETTER_COLOR, mesh: render.cover, offset: coverOffset, flipped: true },
  ]);
}

export function downloadPlug(render: PlugRender, config: PlugConfig, format: MeshFormat): void {
  triggerDownload(buildPlugFile(render, format), `${plugFileSlug(config)}.${format === 'stl' ? 'zip' : '3mf'}`);
}
