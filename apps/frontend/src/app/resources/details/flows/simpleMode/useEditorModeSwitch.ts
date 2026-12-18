import { useCallback, useState } from 'react';
import {
  fromGraph,
  toGraph,
  type FlowEditorMode,
  type SimpleFlowGraph,
  type SimpleFlowRemoval,
} from '@attraccess/application-models';
import {
  getResourceFlowCanvas,
  useUpdateResourceFlow,
  type ApiError,
  type ResourceFlowSaveDto,
} from '@attraccess/react-query-client';
import { nanoid } from 'nanoid';
import { useToastMessage } from '../../../../../components/toastProvider';
import { useSaveFlowCanvas, type FlowOwner } from '../flowOwner';
import type { EditorBridge } from '../editorBridge';
import { useSimpleModeTranslations } from './useSimpleModeTranslations';

type EditorMode = FlowEditorMode;

export type ModeDialog =
  | { kind: 'unsaved'; target: EditorMode }
  | { kind: 'discard'; target: EditorMode }
  | { kind: 'removal'; graph: SimpleFlowGraph; removed: SimpleFlowRemoval[] };

interface Options {
  owner: Extract<FlowOwner, { kind: 'resource' }>;
  bridge: EditorBridge;
  /** Called after the mode of the flow changed on the server. */
  onChanged: () => void;
}

/**
 * Switches a resource flow between its wizard and its canvas. Changes that are not saved are saved first, after
 * asking. Going to simple mode lists what the wizard cannot show, and removes it only once that is confirmed.
 */
export function useEditorModeSwitch({ owner, bridge, onChanged }: Options) {
  const { t, tExists } = useSimpleModeTranslations();
  const toast = useToastMessage();
  const [dialog, setDialog] = useState<ModeDialog | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const setMode = useUpdateResourceFlow();
  const { saveAsync } = useSaveFlowCanvas(owner, {});
  const { resourceId, flowId } = owner;

  const patch = useCallback(
    async (editorMode: EditorMode) => {
      await setMode.mutateAsync({ path: { resourceId, flowId }, body: { editorMode } });
      onChanged();
    },
    [setMode, resourceId, flowId, onChanged],
  );

  /** Switches once everything is saved. */
  const proceed = useCallback(
    async (target: EditorMode) => {
      if (target === 'advanced') return patch('advanced');
      const { data: graph } = await getResourceFlowCanvas({ path: { resourceId, flowId }, throwOnError: true });
      const { removed } = fromGraph(graph);
      if (removed.length > 0) {
        setDialog({ kind: 'removal', graph, removed });
        return;
      }
      await patch('simple');
    },
    [patch, resourceId, flowId],
  );

  const run = useCallback(
    async (work: () => Promise<void>) => {
      setIsBusy(true);
      try {
        await work();
      } catch (error) {
        setDialog(null);
        const apiError = error as ApiError;
        if (apiError?.status !== undefined) toast.apiError({ error: apiError, t, tExists, baseTranslationKey: 'api' });
      } finally {
        setIsBusy(false);
      }
    },
    [toast, t, tExists],
  );

  const request = useCallback(
    (target: EditorMode) => {
      if (bridge.current?.isDirty) {
        // Changes that cannot be saved as they are can only be dropped.
        setDialog({ kind: bridge.current.canSave === false ? 'discard' : 'unsaved', target });
        return;
      }
      void run(() => proceed(target));
    },
    [bridge, proceed, run],
  );

  const confirm = useCallback(() => {
    const current = dialog;
    if (!current) return;
    if (current.kind === 'discard') {
      setDialog(null);
      void run(() => proceed(current.target));
      return;
    }
    if (current.kind === 'unsaved') {
      setDialog(null);
      void run(async () => {
        try {
          await bridge.current?.save();
        } catch {
          // The editor has shown why its save failed; the switch does not happen.
          return;
        }
        await proceed(current.target);
      });
      return;
    }
    setDialog(null);
    void run(async () => {
      const trimmed = toGraph(fromGraph(current.graph).config, current.graph, { newId: nanoid });
      await saveAsync(trimmed as ResourceFlowSaveDto);
      await patch('simple');
    });
  }, [dialog, bridge, proceed, run, saveAsync, patch]);

  return { dialog, isBusy, request, confirm, cancel: () => setDialog(null) };
}
