// Wavefront OBJ: vertices and faces. Its colours live in separate files, which are not uploaded.
import { MeshBuilder } from './mesh';
import { ModelError, type ModelLimits, type SourceMesh } from './types';

export function parseObj(data: Buffer, name: string, limits: ModelLimits): SourceMesh[] {
  const builder = new MeshBuilder(limits);
  const vertices: [number, number, number][] = [];
  let colored = false;
  for (const line of data.toString('utf8').split('\n')) {
    const [kind, ...parts] = line.trim().split(/\s+/);
    if (kind === 'v') vertices.push([Number(parts[0]), Number(parts[1]), Number(parts[2])]);
    else if (kind === 'usemtl') colored = true;
    else if (kind === 'f') {
      const face = parts.map((part) => {
        const number = Number.parseInt(part, 10);
        const vertex = vertices[number < 0 ? vertices.length + number : number - 1];
        if (!vertex) throw new ModelError('model_unreadable');
        return builder.vertex(...vertex);
      });
      // A polygon becomes a fan of triangles.
      for (let i = 2; i < face.length; i++) builder.triangle(face[0], face[i - 1], face[i]);
    }
  }
  return [{ name, ...builder.build(), color: null, paintColors: [], paint: null, colorsDropped: colored }];
}
