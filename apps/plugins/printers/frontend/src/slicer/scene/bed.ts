// The build plate both 3D views stand on: a solid slab with a grid, light or dark like the page.
import {
  BufferAttribute,
  BufferGeometry,
  ExtrudeGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  ShadowMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
} from 'three';
import { rectOf } from '../../../../shared/slicer/geometry';
import type { BuildVolume } from '../../../../shared/slicer/types';

const THICKNESS = 3;
const LIGHT = {
  top: '#f4f5f7',
  side: '#c9ced6',
  excluded: '#e3dcd9',
  fine: '#dfe3e8',
  bold: '#c3c9d2',
  edge: '#9aa3af',
};
const DARK = {
  top: '#2c3138',
  side: '#1b1e23',
  excluded: '#3a3234',
  fine: '#39404a',
  bold: '#4b545f',
  edge: '#717c8a',
};

function segments(points: number[], order: number): LineSegments<BufferGeometry, LineBasicMaterial> {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  // Drawn into no depth: the frame of a selection, which lies just above it, is not nicked where lines cross it.
  const lines = new LineSegments(geometry, new LineBasicMaterial({ depthWrite: false }));
  lines.renderOrder = order;
  return lines;
}

/** Every `step` mm across the bed; for a round bed only what lies on it. */
function grid(volume: BuildVolume, step: number, skip: number): number[] {
  const bed = rectOf(volume.bed);
  const points: number[] = [];
  const isSkipped = (at: number) => skip > 0 && Math.abs(at % skip) < 0.01;
  const cut = (at: number, axis: 0 | 1): [number, number] | null => {
    const hits: number[] = [];
    volume.bed.forEach((from, index) => {
      const to = volume.bed[(index + 1) % volume.bed.length];
      if (from[axis] <= at === to[axis] <= at) return;
      const other = axis === 0 ? 1 : 0;
      hits.push(from[other] + ((at - from[axis]) / (to[axis] - from[axis])) * (to[other] - from[other]));
    });
    return hits.length < 2 ? null : [Math.min(...hits), Math.max(...hits)];
  };
  for (let x = Math.ceil(bed.minX / step) * step; x < bed.maxX; x += step) {
    const ends = isSkipped(x) ? null : cut(x, 0);
    if (ends) points.push(x, ends[0], 0, x, ends[1], 0);
  }
  for (let y = Math.ceil(bed.minY / step) * step; y < bed.maxY; y += step) {
    const ends = isSkipped(y) ? null : cut(y, 1);
    if (ends) points.push(ends[0], y, 0, ends[1], y, 0);
  }
  return points;
}

export function createBed(volume: BuildVolume) {
  const group = new Group();
  const shapeOf = (area: BuildVolume['bed']) => new Shape(area.map(([x, y]) => new Vector2(x, y)));
  // Only seen from above: from below the plate hides nothing.
  const top = new Mesh(new ShapeGeometry(shapeOf(volume.bed)), new MeshBasicMaterial());
  top.position.z = -0.06;
  const shadow = new Mesh(top.geometry, new ShadowMaterial({ opacity: 0.22 }));
  shadow.position.z = -0.03;
  shadow.receiveShadow = true;
  const nothing = new MeshBasicMaterial({ visible: false });
  const side = new MeshBasicMaterial();
  const rim = new Mesh(new ExtrudeGeometry(shapeOf(volume.bed), { depth: THICKNESS, bevelEnabled: false }), [
    nothing,
    side,
  ]);
  rim.position.z = -THICKNESS - 0.06;
  group.add(top, shadow, rim);
  const excluded = new MeshBasicMaterial();
  for (const area of volume.excluded) {
    const mesh = new Mesh(new ShapeGeometry(shapeOf(area)), excluded);
    mesh.position.z = -0.045;
    group.add(mesh);
  }
  const fine = segments(grid(volume, 10, 50), 1);
  const bold = segments(grid(volume, 50, 0), 1);
  const outlines = [volume.bed, ...volume.excluded].flatMap((area) =>
    area.flatMap(([x, y], index) => {
      const [nx, ny] = area[(index + 1) % area.length];
      return [x, y, 0, nx, ny, 0];
    }),
  );
  const edge = segments(outlines, 1);
  group.add(fine, bold, edge);

  return {
    group,
    paint(isDark: boolean): void {
      const look = isDark ? DARK : LIGHT;
      top.material.color.set(look.top);
      side.color.set(look.side);
      excluded.color.set(look.excluded);
      fine.material.color.set(look.fine);
      bold.material.color.set(look.bold);
      edge.material.color.set(look.edge);
      shadow.material.opacity = isDark ? 0.45 : 0.2;
    },
    dispose(): void {
      group.traverse((item) => {
        if (item instanceof Mesh || item instanceof LineSegments) item.geometry.dispose();
      });
      for (const material of [top.material, shadow.material, side, nothing, excluded]) material.dispose();
      for (const lines of [fine, bold, edge]) lines.material.dispose();
    },
  };
}
