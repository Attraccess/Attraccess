import { useCallback, useEffect, useMemo } from 'react';
import type { Edge, Node } from '@xyflow/react';
import {
  FlowDocumentCanvasDto,
  FlowRepairProblemCode,
  FlowRepairProblemDto,
  ResourceFlowEdgeDto,
  ResourceFlowNodeDto,
  useGetResourceFlow,
} from '@attraccess/react-query-client';
import { useTranslations, useTranslationState, type TFunction } from '@attraccess/plugins-frontend-ui';
import { usePtrStore } from '../../../../../stores/ptr.store';
import { useToastMessage } from '../../../../../components/toastProvider';
import { getApiErrorCode } from '../../../../../utils/apiError';
import { useFlowContext } from '../context/index';
import { useOptionalFlowEditSession } from '../editSession/flowEditSessionContext';
import { useFlowCanvasQuery, useFlowNodeSchemasQuery, useSaveFlowCanvas } from '../flowOwner';
import { useFlowImportExport } from '../flowImportExport';
import de from '../de.json';
import en from '../en.json';
import nodesDeTranslations from '../node/de.json';
import nodesEnTranslations from '../node/en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import { edgesHaveChanged, nodesHaveChanged } from './flowComparison';
import { connectedEdges } from './connectedEdges';
import { withNewIds } from '../importFlowDocument';
import type { CheckedDocument } from '../repair/flowDocument';
import { useCheckFlowDocument } from '../repair/flowRepairApi';
import { problemMessage } from '../repair/repairProblemText';
import { useFlowRepairTranslations } from '../repair/useFlowRepairTranslations';

/** A problem that is solved in the editor of its node, as the canvas marks it. */
const nodeErrorOf = (problem: FlowRepairProblemDto, t: TFunction, language: string) => ({
  nodeId: problem.nodeId ?? '',
  field: problem.field ?? 'data',
  // A template is read by a program that speaks English only.
  message:
    (problem.code !== FlowRepairProblemCode.BROKEN_TEMPLATE && problemMessage(problem, language)) ||
    t(`codes.${problem.code}.why`, problem.details),
});

/**
 * Loads the saved flow into the editor and offers save, import and export. Also turns off pull-to-refresh
 * while the canvas is open, because dragging on the canvas would trigger it.
 */
export function useFlowCanvasData({ onFileRejected }: { onFileRejected: (file: CheckedDocument) => void }) {
  const { owner, nodes, edges, setNodes, setEdges, setValidationErrors } = useFlowContext();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const { t: tNodeTranslations, tExists: tNodeExists } = useTranslations({
    de: nodesDeTranslations,
    en: nodesEnTranslations,
  });
  const { t: tRepair } = useFlowRepairTranslations();
  const language = useTranslationState((state) => state.language);
  const { setPullToRefreshIsEnabled } = usePtrStore();
  const toast = useToastMessage();
  const { onSaved, beforeSave, onSaveFailed } = useOptionalFlowEditSession() ?? {};

  useEffect(() => {
    setPullToRefreshIsEnabled(false);
    return () => {
      setPullToRefreshIsEnabled(true);
    };
  }, [setPullToRefreshIsEnabled]);

  // The export file of a resource flow is named after it.
  const { data: resourceFlow } = useGetResourceFlow(
    { path: { resourceId: owner.kind === 'resource' ? owner.resourceId : 0, flowId: owner.flowId } },
    undefined,
    { enabled: owner.kind === 'resource' },
  );
  const { data: originalFlowData, isFetching: isFlowFetching, isError: isFlowError } = useFlowCanvasQuery(owner);
  const isFlowLoading = !originalFlowData && isFlowFetching;
  const { data: nodeSchemas } = useFlowNodeSchemasQuery(owner);
  const nodeTitle = useCallback(
    (nodeType: string) => {
      const titleKey = 'nodes.' + nodeType + '.title';
      if (tNodeExists(titleKey)) return tNodeTranslations(titleKey);
      return nodeSchemas?.find((schema) => schema.type === nodeType)?.label ?? nodeType;
    },
    [nodeSchemas, tNodeExists, tNodeTranslations],
  );

  const {
    save: saveFlow,
    saveAsync: saveFlowAsync,
    isError: saveFailed,
    isPending: isSaving,
  } = useSaveFlowCanvas(owner, {
    // Saving ends edit mode on the server: the saved flow runs, and the page shows it view-only again.
    onSuccess: onSaved,
    onError: (error) => {
      // A 409 for a lease that is gone shows the flow view-only at once; the toast below says to edit again.
      onSaveFailed?.(error);
      const rejected = (error.body as { nodes?: Array<{ nodeId: string; nodeType: string }> } | undefined)?.nodes;
      const code = getApiErrorCode(error);
      const refusal = `saveRefused.${code}`;
      if (code && tExists(refusal)) {
        const nodeNames = [...new Set((rejected ?? []).map((node) => nodeTitle(node.nodeType)))].join(', ');
        toast.error({ title: t('saveRefused.title'), description: t(refusal, { nodes: nodeNames }) });
        return;
      }
      // 400 from a global flow: some nodes do not support global flows. Name them instead of a generic error.
      if (error.status === 400 && Array.isArray(rejected) && rejected.length > 0) {
        toast.error({
          title: t('global.saveUnsupportedNodes.title'),
          description: t('global.saveUnsupportedNodes.description', {
            nodes: [...new Set(rejected.map((node) => nodeTitle(node.nodeType)))].join(', '),
          }),
        });
        return;
      }
      toast.apiError({
        error,
        t,
        tExists,
        baseTranslationKey: 'api',
      });
    },
  });

  const loadCanvas = useCallback(
    (canvas: FlowDocumentCanvasDto, problems: readonly FlowRepairProblemDto[]) => {
      setNodes(canvas.nodes as Node[]);
      setEdges(canvas.edges as Edge[]);
      setValidationErrors(problems.map((problem) => nodeErrorOf(problem, tRepair, language)));
      const hasProblems = problems.length > 0;
      const show = hasProblems ? toast.warning : toast.success;
      show({
        title: tRepair('shown.title'),
        description: tRepair(hasProblems ? 'shown.problems' : 'shown.description'),
      });
    },
    [setNodes, setEdges, setValidationErrors, toast, tRepair, language],
  );
  const importCanvas = useCallback(
    (file: CheckedDocument) => {
      if (!file.canvas) return;
      const imported = withNewIds(file.canvas, file.problems, owner.flowId);
      loadCanvas(imported.canvas, imported.problems);
    },
    [loadCanvas, owner.flowId],
  );

  const { handleExport, handleImportClick } = useFlowImportExport({
    nodes,
    edges,
    resourceId: owner.kind === 'resource' ? owner.resourceId : undefined,
    flowName: resourceFlow?.name,
    flowId: owner.flowId,
    checkDocument: useCheckFlowDocument(owner),
    onImport: importCanvas,
    onReject: onFileRejected,
    t,
  });

  /** Puts the saved flow back on the canvas. */
  const resetCanvas = useCallback(() => {
    setNodes(originalFlowData?.nodes ?? []);
    setEdges(originalFlowData?.edges ?? []);
    setValidationErrors(originalFlowData?.validationErrors ?? []);
  }, [originalFlowData, setNodes, setEdges, setValidationErrors]);
  useEffect(() => {
    if (originalFlowData) resetCanvas();
  }, [originalFlowData, resetCanvas]);

  const flowHasChanged = useMemo(
    () =>
      nodesHaveChanged(originalFlowData?.nodes ?? [], nodes) || edgesHaveChanged(originalFlowData?.edges ?? [], edges),
    [nodes, edges, originalFlowData?.nodes, originalFlowData?.edges],
  );

  // The heartbeat stops before the save is sent, so a renewal cannot pause the flow again after it.
  const save = useCallback(
    ({ repairsStoppedFlow }: { repairsStoppedFlow: boolean }) => {
      const body = {
        nodes: nodes as ResourceFlowNodeDto[],
        edges: connectedEdges(nodes, edges) as ResourceFlowEdgeDto[],
        // The API refuses any other save of a stopped flow, so a canvas opened before the stop cannot end it.
        ...(repairsStoppedFlow && { repairsStoppedFlow }),
      };
      if (!beforeSave) saveFlow(body);
      else void beforeSave().then(() => saveFlow(body));
    },
    [nodes, edges, saveFlow, beforeSave],
  );

  const saveAsync = useCallback(
    async ({ repairsStoppedFlow }: { repairsStoppedFlow: boolean }) => {
      const body = {
        nodes: nodes as ResourceFlowNodeDto[],
        edges: connectedEdges(nodes, edges) as ResourceFlowEdgeDto[],
        ...(repairsStoppedFlow && { repairsStoppedFlow }),
      };
      await beforeSave?.();
      return saveFlowAsync(body);
    },
    [nodes, edges, saveFlowAsync, beforeSave],
  );

  return {
    saveAsync,
    originalFlowData,
    isFlowError,
    isFlowLoading,
    saveFailed,
    isSaving,
    flowHasChanged,
    save,
    handleExport,
    handleImportClick,
    resetCanvas,
    loadCanvas,
    importCanvas,
  };
}
