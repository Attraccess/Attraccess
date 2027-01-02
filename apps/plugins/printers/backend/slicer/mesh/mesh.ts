// Building meshes from triangle soups and keeping them in the plugin's storage.
import { ModelError, type ModelLimits, type SourceMesh } from './types';

export class MeshBuilder {
  private readonly vertices: number[] = [];
  private readonly lookup = new Map<string, number>();
  readonly indices: number[] = [];

  constructor(private readonly limits: ModelLimits) {}

  /** The number of an equal vertex that is there already, or of a new one. */
  vertex(x: number, y: number, z: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new ModelError('model_unreadable');
    const key = `${x},${y},${z}`;
    let index = this.lookup.get(key);
    if (index === undefined) {
      index = this.vertices.length / 3;
      this.vertices.push(x, y, z);
      this.lookup.set(key, index);
    }
    return index;
  }

  triangle(a: number, b: number, c: number): void {
    if (this.indices.length / 3 >= this.limits.maxTriangles) throw new ModelError('model_too_complex');
    this.indices.push(a, b, c);
  }

  /** The vertices centred on their footprint with the lowest point at z = 0. */
  build(): { positions: Float32Array; indices: Uint32Array } {
    if (this.indices.length === 0) throw new ModelError('model_empty');
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.vertices.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis], this.vertices[i]);
      max[axis] = Math.max(max[axis], this.vertices[i]);
    }
    const offset = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
    const positions = new Float32Array(this.vertices.length);
    for (let i = 0; i < positions.length; i++) positions[i] = this.vertices[i] - offset[i % 3];
    return { positions, indices: Uint32Array.from(this.indices) };
  }
}

export function sizeOf(positions: ArrayLike<number>): [number, number, number] {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3], positions[i]);
    max[i % 3] = Math.max(max[i % 3], positions[i]);
  }
  return [0, 1, 2].map((axis) => Math.round((max[axis] - min[axis]) * 1000) / 1000) as [number, number, number];
}

/** The stored form: header length, JSON header, positions, indices. */
export function serializeMesh(mesh: SourceMesh): Buffer {
  const { positions, indices, ...rest } = mesh;
  let header = JSON.stringify({ ...rest, vertices: positions.length / 3, triangles: indices.length / 3 });
  // The arrays behind it have to start on a multiple of four.
  header += ' '.repeat((4 - (Buffer.byteLength(header) % 4)) % 4);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(Buffer.byteLength(header));
  return Buffer.concat([
    length,
    Buffer.from(header),
    Buffer.from(positions.buffer, positions.byteOffset, positions.byteLength),
    Buffer.from(indices.buffer, indices.byteOffset, indices.byteLength),
  ]);
}

export function deserializeMesh(data: Buffer): SourceMesh {
  const headerBytes = data.readUInt32LE(0);
  const header = JSON.parse(data.subarray(4, 4 + headerBytes).toString('utf8')) as Omit<
    SourceMesh,
    'positions' | 'indices'
  > & { vertices: number; triangles: number };
  const { vertices, triangles, ...rest } = header;
  const copy = new ArrayBuffer(data.length - 4 - headerBytes);
  Buffer.from(copy).set(data.subarray(4 + headerBytes));
  return {
    ...rest,
    positions: new Float32Array(copy, 0, vertices * 3),
    indices: new Uint32Array(copy, vertices * 12, triangles * 3),
  };
}
