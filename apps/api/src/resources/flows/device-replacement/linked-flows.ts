// "Send to flow" hands all data on: what reads it can be in another flow.
import { LinkOutNodeDataSchema, ResourceFlowNodeType } from '@attraccess/application-models';
import type { FlowGraphStore } from '../flow-graph.port';
import type { Canvas } from './later-steps';

const LINK_OUT: string = ResourceFlowNodeType.LINK_OUT;
/** Stands for flows that only a run can name: they may read everything. */
const ANY_FLOW = 'any flow';

/** The canvas with those of all flows it sends to, joined where the data arrives. */
export async function withLinkedFlows(
  flowId: number,
  canvas: Canvas,
  graph: Pick<FlowGraphStore, 'loadCanvas'>,
): Promise<Canvas> {
  const isLink = ({ type }: { type: string }) => type === LINK_OUT;
  if (!canvas.nodes.some(isLink)) return canvas;
  const joined = { nodes: [...canvas.nodes], edges: [...canvas.edges] };
  const known = new Set([flowId]);
  for (const { id, data } of joined.nodes.filter(isLink)) await follow(id, data);
  return joined;

  async function follow(sender: string, data: unknown): Promise<void> {
    const link = LinkOutNodeDataSchema.safeParse(data);
    // Without a target it sends nothing.
    if (!link.success) return;
    if (link.data.mode === 'byName') {
      joined.nodes.push({ id: ANY_FLOW, type: ANY_FLOW, data: '{{json this}}' });
      joined.edges.push({ source: sender, target: ANY_FLOW });
      return;
    }
    for (const target of link.data.targets) {
      joined.edges.push({ source: sender, target: target.nodeId });
      if (known.has(target.flowId)) continue;
      known.add(target.flowId);
      const other = await graph.loadCanvas(target.flowId);
      joined.nodes.push(...other.nodes);
      joined.edges.push(...other.edges);
      for (const next of other.nodes.filter(isLink)) await follow(next.id, next.data);
    }
  }
}
