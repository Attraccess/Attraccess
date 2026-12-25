// What the editor draws: plain triangles with a colour state each; painted triangles are split as they were painted.
import { decodePaint, eachPaintedTriangle, type Point } from './paint';
import type { SourceMesh } from './types';

/** `uint32 triangles`, 9 floats per triangle, one byte of colour state per triangle. */
export function displayMesh(mesh: SourceMesh): Buffer {
  const positions: number[] = [];
  const states: number[] = [];
  const point = (index: number): Point => [
    mesh.positions[index * 3],
    mesh.positions[index * 3 + 1],
    mesh.positions[index * 3 + 2],
  ];
  const add = (triangle: [Point, Point, Point], state: number) => {
    for (const corner of triangle) positions.push(corner[0], corner[1], corner[2]);
    states.push(state);
  };
  for (let t = 0; t < mesh.indices.length / 3; t++) {
    const triangle: [Point, Point, Point] = [
      point(mesh.indices[t * 3]),
      point(mesh.indices[t * 3 + 1]),
      point(mesh.indices[t * 3 + 2]),
    ];
    const paint = mesh.paint?.[t];
    const tree = paint ? decodePaint(paint) : null;
    if (tree) eachPaintedTriangle(tree, triangle, add);
    else add(triangle, 0);
  }
  const header = Buffer.alloc(4);
  header.writeUInt32LE(states.length);
  const floats = Float32Array.from(positions);
  return Buffer.concat([header, Buffer.from(floats.buffer), Buffer.from(Uint8Array.from(states))]);
}
