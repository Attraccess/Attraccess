import { linesOf } from './lines';
import { MeshBuilder } from './mesh';
import { ModelError, type ModelLimits, type SourceMesh } from './types';

const HEADER = 84;
const RECORD = 50;
const VERTEX = /^vertex\s+(\S+)\s+(\S+)\s+(\S+)/;

function binary(data: Buffer, builder: MeshBuilder, count: number): void {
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

function ascii(data: Buffer, builder: MeshBuilder): void {
  const corners: number[] = [];
  for (const line of linesOf(data)) {
    const vertex = VERTEX.exec(line);
    if (!vertex) continue;
    corners.push(builder.vertex(Number(vertex[1]), Number(vertex[2]), Number(vertex[3])));
    if (corners.length < 3) continue;
    builder.triangle(corners[0], corners[1], corners[2]);
    corners.length = 0;
  }
}

export function parseStl(data: Buffer, name: string, limits: ModelLimits): SourceMesh[] {
  const builder = new MeshBuilder(limits);
  const count = data.length >= HEADER ? data.readUInt32LE(80) : -1;
  if (count >= 0 && HEADER + count * RECORD === data.length) {
    if (count > limits.maxTriangles) throw new ModelError('model_too_complex');
    binary(data, builder, count);
  } else {
    if (!/^\s*solid\b/.test(data.toString('utf8', 0, 1024))) throw new ModelError('model_unreadable');
    ascii(data, builder);
  }
  return [{ name, ...builder.build(), color: null, paintColors: [], paint: null, colorsDropped: false }];
}
