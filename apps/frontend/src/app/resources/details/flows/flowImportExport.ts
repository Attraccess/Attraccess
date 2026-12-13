import { useCallback, useMemo } from 'react';
import type { Edge, Node } from '@xyflow/react';
import { useToastMessage } from '../../../../components/toastProvider';
import type {
  FlowDocumentValidationDto,
  ResourceFlowEdgeDto,
  ResourceFlowNodeDto,
} from '@attraccess/react-query-client';
import { FLOW_EXPORT_VERSION } from './flowFile';
import { pointLinksAtFlow } from './importFlowDocument';
import { canOpenOnCanvas, checkedDocument, type CheckedDocument } from './repair/flowDocument';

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
  /** Set for resource flows. */
  resourceId?: number;
  /** The flow's name, part of the export file name of a resource flow. */
  flowName?: string;
  /** Names the export file of a global flow, and of a resource flow whose name has no usable characters. */
  flowId: number;
  /** Has the API check the text of a file. */
  checkDocument: (document: string) => Promise<FlowDocumentValidationDto>;
  /** A flow that can be shown; its problems, if any, can be solved on the canvas. */
  onImport: (file: CheckedDocument) => void;
  /** A file that cannot be used as it is. Nothing of it was loaded. */
  onReject: (file: CheckedDocument) => void;
  t: TranslationFn;
};

/** A flow name as part of a file name: letters and digits of any language, everything else becomes a dash. */
export function fileNameSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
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

export function useFlowImportExport({
  nodes,
  edges,
  resourceId,
  flowName,
  flowId,
  checkDocument,
  onImport,
  onReject,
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
        const text = pointLinksAtFlow(await file.text(), flowId);
        const checked = checkedDocument(text, await checkDocument(text));
        if (canOpenOnCanvas(checked)) onImport(checked);
        else onReject(checked);
      } catch (error) {
        console.error('Failed to import flow:', error);
        toast.error({ title: t('import.error.title'), description: t('import.errors.unknown') });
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
  }, [checkDocument, onImport, onReject, t, toast, flowId]);

  return {
    handleExport,
    handleImportClick,
  };
}
