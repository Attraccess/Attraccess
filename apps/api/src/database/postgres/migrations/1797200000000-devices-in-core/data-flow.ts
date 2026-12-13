// Follows the data of every possible run along the edges and links of all flows.
import { mergeShapes, shapeKey, type Shape } from './data-shape';
import { LINK_OUT, linkReceivers, nodeKey, type Flow, type FlowNode } from './flows';
import { outputsOf, startShape } from './node-outputs';

/** More ways than this to reach one node cannot be told apart in reasonable time. */
const MAX_SHAPES = 2_000;

export interface DataFlow {
  /** What a run can carry when it reaches a node, by node key. Nodes no run reaches are missing. */
  shapes: ReadonlyMap<string, readonly Shape[]>;
  /** Nodes with too many ways to reach them. */
  tooMany: ReadonlySet<string>;
}

type Visit = { key: string; shape: Shape };

class Walker {
  private readonly nodes = new Map<string, { flow: Flow; node: FlowNode }>();
  private readonly edges = new Map<string, { handle: string; target: string }[]>();
  readonly shapes = new Map<string, Map<string, Shape>>();
  readonly tooMany = new Set<string>();
  private readonly open: Visit[] = [];

  constructor(private readonly flows: readonly Flow[]) {
    for (const flow of flows) {
      for (const node of flow.nodes) this.nodes.set(nodeKey(flow.id, node.id), { flow, node });
      for (const edge of flow.edges) {
        const source = nodeKey(flow.id, edge.source);
        const target = { handle: edge.sourceHandle ?? 'output', target: nodeKey(flow.id, edge.target) };
        this.edges.set(source, [...(this.edges.get(source) ?? []), target]);
      }
    }
  }

  walk(): void {
    for (const [key, { node }] of this.nodes) {
      const start = startShape(node, key);
      // Nothing reads the data at a trigger itself; its result leaves on the output.
      if (start) this.leave(key, [{ handle: 'output', shape: start }]);
    }
    for (let visit = this.open.pop(); visit; visit = this.open.pop()) this.visit(visit);
  }

  private visit({ key, shape }: Visit): void {
    const found = this.nodes.get(key);
    if (!found) return;
    if (found.node.type === LINK_OUT) return this.follow(found.node, shape);
    this.leave(key, outputsOf(found.node, shape, key) ?? [{ handle: '*', shape }]);
  }

  private follow(sender: FlowNode, shape: Shape): void {
    for (const { flow, node } of linkReceivers(this.flows, sender)) this.arrive(nodeKey(flow.id, node.id), shape);
  }

  private leave(key: string, outputs: readonly { handle: string; shape: Shape }[]): void {
    for (const { handle, target } of this.edges.get(key) ?? [])
      for (const output of outputs)
        if (output.handle === '*' || output.handle === handle) this.arrive(target, output.shape);
  }

  private arrive(key: string, shape: Shape): void {
    const known = this.shapes.get(key) ?? new Map<string, Shape>();
    this.shapes.set(key, known);
    const name = shapeKey(shape);
    const before = known.get(name);
    const next = before ? mergeShapes(before, shape) : shape;
    if (!next) return;
    if (!before && known.size >= MAX_SHAPES) {
      this.tooMany.add(key);
      return;
    }
    known.set(name, next);
    this.open.push({ key, shape: next });
  }
}

export function followData(flows: readonly Flow[]): DataFlow {
  const walker = new Walker(flows);
  walker.walk();
  return {
    shapes: new Map([...walker.shapes].map(([key, shapes]) => [key, [...shapes.values()]])),
    tooMany: walker.tooMany,
  };
}
