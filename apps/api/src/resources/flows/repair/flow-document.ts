import { randomUUID } from 'crypto';
import type { FlowCanvasInput, FlowRepairProblem, FlowRepairProblemCode } from '@attraccess/application-models';
import { z } from 'zod';

/** The version of flow files. Version 1 files hold node types that no longer exist; nothing converts them. */
export const FLOW_FILE_VERSION = 2;

/** How far apart nodes without a position are placed. */
const NODE_WIDTH = 320;
const MAX_SHAPE_PROBLEMS = 20;

const handle = z.string().nullish();
const coordinate = z.number().finite();

/** A flow file: `{version: 2, nodes, edges}`. Everything else in it is ignored. */
const FlowDocumentSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string().min(1),
      type: z.string().min(1),
      position: z.object({ x: coordinate, y: coordinate }).optional(),
      data: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
  edges: z.array(
    z.object({
      id: z.string().min(1).optional(),
      source: z.string().min(1),
      target: z.string().min(1),
      sourceHandle: handle,
      targetHandle: handle,
    }),
  ),
});

export type FlowDocumentNode = FlowCanvasInput['nodes'][number] & { data: Record<string, unknown> };
export interface FlowDocumentCanvas {
  nodes: FlowDocumentNode[];
  edges: FlowCanvasInput['edges'];
}

export interface FlowDocument {
  /** Null when the text is not a flow at all. */
  canvas: FlowDocumentCanvas | null;
  problems: FlowRepairProblem[];
}

/** A problem that is not about one node. */
export const documentProblem = (
  code: FlowRepairProblemCode,
  details: FlowRepairProblem['details'],
): FlowRepairProblem => ({
  nodeId: null,
  nodeName: null,
  nodeType: null,
  field: null,
  expression: null,
  code,
  details,
});

/** What the user interface has its own words for. */
type Reason = 'not_json' | 'no_nodes' | 'newer_version';

const notAFlow = (message: string, reason?: Reason) =>
  documentProblem('not_a_flow', { message, ...(reason && { reason }) });

/** The JSON in the text. An AI often wraps its answer in a code block with words around it. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const start = text.indexOf('```');
    const block = start < 0 ? null : /^```[a-z]*\s([\s\S]*?)```/i.exec(text.slice(start));
    if (!block) throw error;
    return JSON.parse(block[1]);
  }
}

function versionProblem(raw: object): FlowRepairProblem[] {
  const { version } = raw as { version?: unknown };
  if (version === FLOW_FILE_VERSION) return [];
  if (typeof version === 'number' && version > FLOW_FILE_VERSION) {
    const message = `This file has version ${version}. This Attraccess only knows version ${FLOW_FILE_VERSION}.`;
    return [notAFlow(message, 'newer_version')];
  }
  const known = typeof version === 'number' || typeof version === 'string' ? version : null;
  return [documentProblem('old_file_version', { version: known })];
}

/** `nodes[2].id`, as in the text itself. */
const pathText = (path: readonly PropertyKey[]): string =>
  path.reduce<string>((text, key) => {
    if (typeof key === 'number') return `${text}[${key}]`;
    return text ? `${text}.${String(key)}` : String(key);
  }, '');

/** Reads a pasted text or a flow file. Says what is wrong with its form; the nodes themselves are checked later. */
export function readFlowDocument(text: string): FlowDocument {
  let raw: unknown;
  try {
    raw = parseJson(text);
  } catch (error) {
    const message = `The text is not valid JSON: ${(error as Error).message}`;
    return { canvas: null, problems: [notAFlow(message, 'not_json')] };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    const message = 'The text has to be one JSON object with "nodes" and "edges".';
    return { canvas: null, problems: [notAFlow(message, 'no_nodes')] };
  }
  if (!('nodes' in raw) && !('edges' in raw)) {
    return { canvas: null, problems: [notAFlow('The text has no "nodes" and no "edges".', 'no_nodes')] };
  }
  const parsed = FlowDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .slice(0, MAX_SHAPE_PROBLEMS)
      .map((issue) => notAFlow([pathText(issue.path), issue.message].filter(Boolean).join(': ')));
    return { canvas: null, problems: [...versionProblem(raw), ...problems] };
  }
  return {
    canvas: {
      nodes: parsed.data.nodes.map((node, index) => ({
        ...node,
        position: node.position ?? { x: index * NODE_WIDTH, y: 0 },
        data: node.data ?? {},
      })),
      edges: parsed.data.edges.map((edge) => ({
        id: edge.id ?? randomUUID(),
        source: edge.source,
        sourceHandle: edge.sourceHandle ?? null,
        target: edge.target,
        targetHandle: edge.targetHandle ?? null,
      })),
    },
    problems: versionProblem(raw),
  };
}
