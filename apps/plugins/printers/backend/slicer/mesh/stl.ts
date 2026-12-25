import { MeshBuilder } from './mesh';
import { ModelError, type ModelLimits, type SourceMesh } from './types';

const HEADER = 84;
const RECORD = 50;

function binary(data: Buffer, builder: MeshBuilder): void {
  const count = data.readUInt32LE(80);
  for (let t = 0; t < count; t++) {
    const at = HEADER + t * RECORD + 12;
    const corner = (i: number) =>
      builder.vertex(
        data.readFloatLE(at + i * 12),
        data.readFloatLE(at + i * 12 + 4),
        data.readFloatLE(at + i * 12 + 8),
      );
    builder.triangle(corner(0), corner(1), corner(2));
  }
}

function ascii(text: string, builder: MeshBuilder): void {
  const corners: number[] = [];
  for (const [, x, y, z] of text.matchAll(/^\s*vertex\s+(\S+)\s+(\S+)\s+(\S+)/gm)) {
    corners.push(builder.vertex(Number(x), Number(y), Number(z)));
    if (corners.length === 3) {
      builder.triangle(corners[0], corners[1], corners[2]);
      corners.length = 0;
    }
  }
}

export function parseStl(data: Buffer, name: string, limits: ModelLimits): SourceMesh[] {
  const builder = new MeshBuilder(limits);
  const isBinary = data.length >= HEADER && HEADER + data.readUInt32LE(80) * RECORD === data.length;
  if (isBinary) binary(data, builder);
  else {
    const text = data.toString('utf8');
    if (!/^\s*solid\b/.test(text)) throw new ModelError('model_unreadable');
    ascii(text, builder);
  }
  return [{ name, ...builder.build(), color: null, paintColors: [], paint: null, colorsDropped: false }];
}
