import { useCallback, useMemo } from 'react';
import type { Edge, Node } from '@xyflow/react';
import { useToastMessage } from '../../../../components/toastProvider';
import { ResourceFlowEdgeDto, ResourceFlowNodeDto, ResourceFlowNodeType } from '@attraccess/react-query-client';

export type FlowExportPayload = {
  version: number;
  exportedAt: string;
  nodes: ResourceFlowNodeDto[];
  edges: ResourceFlowEdgeDto[];
};

export type TranslationFn = (key: string, options?: Record<string, unknown>) => string;

export type FlowImportExportProps = {
  nodes: Node[];
  edges: Edge[];
  setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
  setEdges: React.Dispatch<React.SetStateAction<Edge[]>>;
  /** Set for resource flows. */
  resourceId?: number;
  /** The flow's name, part of the export file name of a resource flow. */
  flowName?: string;
  /** Names the export file of a global flow, and of a resource flow whose name has no usable characters. */
  flowId?: number;
  /**
   * Returns the display names of imported nodes the flow cannot hold (for example a node that does not
   * support global flows). An import with any of them is rejected as a whole, so nothing unsupported ever
   * reaches the canvas or gets saved.
   */
  findUnsupportedNodes?: (nodes: ResourceFlowNodeDto[]) => string[];
  t: TranslationFn;
};

export const FLOW_EXPORT_VERSION = 1;

export const INVALID_STRUCTURE_ERROR = 'invalidStructure';

/** A flow name as part of a file name: letters and digits of any language, everything else becomes a dash. */
export function fileNameSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
}

export class UnsupportedNodesError extends Error {
  constructor(public readonly nodeNames: string[]) {
    super('unsupportedNodes');
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeNodes(nodes: Node[]): ResourceFlowNodeDto[] {
  return nodes.map((node) => ({
    id: node.id,
    type: node.type as ResourceFlowNodeDto['type'],
    position: {
      x: Number.isFinite(node.position?.x) ? node.position.x : 0,
      y: Number.isFinite(node.position?.y) ? node.position.y : 0,
    },
    data: isRecord(node.data) ? node.data : {},
  }));
}

export function sanitizeEdges(edges: Edge[]): ResourceFlowEdgeDto[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
  }));
}

export function buildFlowExport(nodes: Node[], edges: Edge[]): FlowExportPayload {
  return {
    version: FLOW_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    nodes: sanitizeNodes(nodes),
    edges: sanitizeEdges(edges),
  };
}

/**
 * Imported nodes get new ids, so a "Send to flow" target that points at a receiver inside the imported flow follows its
 * receiver: it now names the flow the file is imported into and the receiver's new id. Targets in other flows are kept.
 */
function remapLinkTargets(
  data: Record<string, unknown>,
  idMap: Map<string, string>,
  importedIntoFlowId?: number,
): Record<string, unknown> {
  if (!Array.isArray(data.targets)) return data;
  return {
    ...data,
    targets: data.targets.map((target: unknown) => {
      if (!isRecord(target) || typeof target.nodeId !== 'string') return target;
      const newNodeId = idMap.get(target.nodeId);
      if (!newNodeId) return target;
      return {
        ...target,
        nodeId: newNodeId,
        ...(importedIntoFlowId === undefined ? {} : { flowId: importedIntoFlowId }),
      };
    }),
  };
}

export function parseFlowImport(
  raw: unknown,
  importedIntoFlowId?: number,
): { nodes: ResourceFlowNodeDto[]; edges: ResourceFlowEdgeDto[] } {
  if (!isRecord(raw)) {
    throw new Error(INVALID_STRUCTURE_ERROR);
  }

  const flowData = Array.isArray(raw.nodes) && Array.isArray(raw.edges) ? raw : isRecord(raw.flow) ? raw.flow : null;

  if (!flowData || !Array.isArray(flowData.nodes) || !Array.isArray(flowData.edges)) {
    throw new Error(INVALID_STRUCTURE_ERROR);
  }

  const idMap = new Map<string, string>();

  const nodes = flowData.nodes.map((node) => {
    if (!isRecord(node)) {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    const { id, type, position } = node;
    if (typeof id !== 'string' || typeof type !== 'string' || !isRecord(position)) {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    const x = Number(position.x);
    const y = Number(position.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    const data = isRecord(node.data) ? node.data : {};
    const newId = crypto.randomUUID();
    idMap.set(id, newId);

    return {
      id: newId,
      type: type as ResourceFlowNodeDto['type'],
      position: { x, y },
      data,
    };
  });

  for (const node of nodes) {
    if (node.type === ResourceFlowNodeType.LINK_OUT) node.data = remapLinkTargets(node.data, idMap, importedIntoFlowId);
  }

  const edges = flowData.edges.map((edge) => {
    if (!isRecord(edge)) {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    const { id, source, target, sourceHandle, targetHandle } = edge;
    if (typeof id !== 'string' || typeof source !== 'string' || typeof target !== 'string') {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    if (
      (sourceHandle !== undefined && sourceHandle !== null && typeof sourceHandle !== 'string') ||
      (targetHandle !== undefined && targetHandle !== null && typeof targetHandle !== 'string')
    ) {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    const newSource = idMap.get(source);
    const newTarget = idMap.get(target);
    if (!newSource || !newTarget) {
      throw new Error(INVALID_STRUCTURE_ERROR);
    }

    return {
      id: crypto.randomUUID(),
      source: newSource,
      target: newTarget,
      sourceHandle: (sourceHandle as string | null | undefined) ?? null,
      targetHandle: (targetHandle as string | null | undefined) ?? null,
    };
  });

  return { nodes, edges };
}

export function useFlowImportExport({
  nodes,
  edges,
  setNodes,
  setEdges,
  resourceId,
  flowName,
  flowId,
  findUnsupportedNodes,
  t,
}: FlowImportExportProps) {
  const toast = useToastMessage();

  const exportFileName = useMemo(() => {
    if (resourceId) {
      const slug = fileNameSlug(flowName ?? '') || String(flowId ?? '');
      return `resource-${resourceId}-flow${slug ? `-${slug}` : ''}.json`;
    }
    return flowId ? `global-flow-${flowId}.json` : 'resource-flow.json';
  }, [resourceId, flowName, flowId]);

  const handleExport = useCallback(() => {
    try {
      const payload = buildFlowExport(nodes, edges);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = exportFileName;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success({
        title: t('export.success.title'),
        description: t('export.success.description'),
      });
    } catch (error) {
      console.error('Failed to export flow:', error);
      toast.error({
        title: t('export.error.title'),
        description: t('export.error.description'),
      });
    }
  }, [edges, exportFileName, nodes, t, toast]);

  const handleImportClick = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.display = 'none';

    const host = document.body ?? document.documentElement;
    if (!host) {
      return;
    }

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) {
        return;
      }
      cleanedUp = true;
      input.remove();
    };

    const handleChange = async () => {
      const file = input.files?.[0];
      if (!file) {
        cleanup();
        return;
      }

      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const importedFlow = parseFlowImport(parsed, flowId);

        const unsupported = findUnsupportedNodes?.(importedFlow.nodes) ?? [];
        if (unsupported.length > 0) {
          throw new UnsupportedNodesError(unsupported);
        }

        setNodes(importedFlow.nodes as Node[]);
        setEdges(importedFlow.edges as Edge[]);

        toast.success({
          title: t('import.success.title'),
          description: t('import.success.description'),
        });
      } catch (error) {
        console.error('Failed to import flow:', error);
        const errorKey =
          error instanceof SyntaxError
            ? 'invalidJson'
            : error instanceof Error && error.message === INVALID_STRUCTURE_ERROR
              ? 'invalidStructure'
              : 'unknown';

        toast.error({
          title: t('import.error.title'),
          description:
            error instanceof UnsupportedNodesError
              ? t('import.errors.unsupportedNodes', { nodes: [...new Set(error.nodeNames)].join(', ') })
              : t(`import.errors.${errorKey}`),
        });
      } finally {
        cleanup();
      }
    };

    input.addEventListener('change', handleChange, { once: true });
    window.addEventListener(
      'focus',
      () => {
        if (!cleanedUp && !input.files?.length) {
          cleanup();
        }
      },
      { once: true },
    );

    host.appendChild(input);
    input.click();
  }, [setNodes, setEdges, findUnsupportedNodes, t, toast, flowId]);

  return {
    handleExport,
    handleImportClick,
  };
}
