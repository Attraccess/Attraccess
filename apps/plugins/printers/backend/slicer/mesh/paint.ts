// OrcaSlicer's (and PrusaSlicer's) painted triangles: a tree that splits a triangle, written as hex digits, read from
// the end. A node's digit holds the number of split sides (low two bits) and either the special side or, for a leaf,
// the colour state.

export type PaintNode =
  | { state: number }
  | { sides: number; special: number; /** In the order of the string: the last part first. */ children: PaintNode[] };

const MAX_NODES = 20_000;
/** The highest colour state a leaf's digits can name. */
export const MAX_PAINT_STATE = 18 + 15;

/** Null for a string that is no complete tree. */
export function decodePaint(text: string): PaintNode | null {
  let at = text.length;
  let nodes = 0;
  const next = (): number => {
    at -= 1;
    const value = at < 0 ? NaN : Number.parseInt(text[at], 16);
    if (Number.isNaN(value)) throw new Error('paint');
    return value;
  };
  const read = (): PaintNode => {
    if (++nodes > MAX_NODES) throw new Error('paint');
    const code = next();
    const sides = code & 0b11;
    if (sides === 0) {
      if ((code & 0b1100) !== 0b1100) return { state: code >> 2 };
      const nibble = next();
      return { state: nibble === 0b1111 ? next() + 18 : nibble + 3 };
    }
    const special = sides === 3 ? 0 : code >> 2;
    if (special > 2) throw new Error('paint');
    const children: PaintNode[] = [];
    for (let child = 0; child <= sides; child++) children.push(read());
    return { sides, special, children };
  };
  try {
    const root = read();
    return at === 0 ? root : null;
  } catch {
    return null;
  }
}

export function encodePaint(root: PaintNode): string {
  const nibbles: number[] = [];
  const write = (node: PaintNode) => {
    if ('state' in node) {
      if (node.state < 3) nibbles.push(node.state << 2);
      else if (node.state < 18) nibbles.push(0b1100, node.state - 3);
      else nibbles.push(0b1100, 0b1111, node.state - 18);
      return;
    }
    nibbles.push(node.sides | (node.special << 2));
    node.children.forEach(write);
  };
  write(root);
  return nibbles
    .reverse()
    .map((nibble) => nibble.toString(16).toUpperCase())
    .join('');
}

export function mapStates(node: PaintNode, map: (state: number) => number): PaintNode {
  if ('state' in node) return { state: map(node.state) };
  const children = node.children.map((child) => mapStates(child, map));
  const first = children[0];
  // Parts that all became the same colour are one triangle again.
  if ('state' in first && children.every((child) => 'state' in child && child.state === first.state)) return first;
  return { ...node, children };
}

export function eachState(node: PaintNode, visit: (state: number) => void): void {
  if ('state' in node) visit(node.state);
  else for (const child of node.children) eachState(child, visit);
}

export type Point = [number, number, number];

/** Calls `visit` with every part of the triangle and its colour state. */
export function eachPaintedTriangle(
  node: PaintNode,
  triangle: [Point, Point, Point],
  visit: (triangle: [Point, Point, Point], state: number) => void,
): void {
  if ('state' in node) return visit(triangle, node.state);
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const s = node.special;
  const v = [triangle[s], triangle[(s + 1) % 3], triangle[(s + 2) % 3]];
  let parts: [Point, Point, Point][];
  if (node.sides === 1) {
    const m = mid(v[1], v[2]);
    parts = [
      [v[0], v[1], m],
      [m, v[2], v[0]],
    ];
  } else if (node.sides === 2) {
    const a = mid(v[0], v[1]);
    const b = mid(v[0], v[2]);
    parts = [
      [v[0], a, b],
      [a, v[1], b],
      [v[1], v[2], b],
    ];
  } else {
    const a = mid(v[0], v[1]);
    const b = mid(v[1], v[2]);
    const c = mid(v[2], v[0]);
    parts = [
      [v[0], a, c],
      [a, v[1], b],
      [b, v[2], c],
      [a, b, c],
    ];
  }
  node.children.forEach((child, index) => eachPaintedTriangle(child, parts[parts.length - 1 - index], visit));
}
