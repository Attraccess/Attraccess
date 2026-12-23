import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAppTheme } from '@attraccess/ui';
import { useCallback, useMemo, useRef } from 'react';
import { flowOwnerKey } from './flowOwner';
import { useNodeSchemasSettled } from './canvas/useNodeSchemasSettled';
import { Background, BackgroundVariant, Controls, ReactFlow, Panel, SelectionMode } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ButtonGroup, Spinner } from '@heroui/react';
import {
  BoxSelectIcon,
  Braces as BracesIcon,
  DownloadIcon,
  FlaskConicalIcon,
  HandIcon,
  LayoutGridIcon,
  LogsIcon,
  PlusIcon,
  RadioTowerIcon,
  SaveIcon,
  UploadIcon,
} from 'lucide-react';
import { NodeCatalogHandle, NodeCatalogPanel } from './nodeCatalog';
import { LogViewer } from './logViewer';
import { VariablesModal } from './variablesModal';
import { FlowNodeQuerySelection } from './FlowNodeQuerySelection';
import { EdgeWithDeleteButton } from './edgeWithDeleteButton';
import { useCanvasInteractionMode } from './canvas/useCanvasInteractionMode';
import { useFlowKeyboardShortcuts } from './canvas/useFlowKeyboardShortcuts';
import { useFlowLayoutActions } from './canvas/useFlowLayoutActions';
import { useToolbarFitPadding } from './canvas/useToolbarFitPadding';
import { FitViewOptionsContext } from './canvas/fitViewOptionsContext';
import { useFlowNodeDrop } from './canvas/useFlowNodeDrop';
import { useFlowRunFeedback } from './canvas/useFlowRunFeedback';
import { useFlowContext } from './context/index';
import de from './de.json';
import en from './en.json';
import nodesDeTranslations from './node/de.json';
import nodesEnTranslations from './node/en.json';
import { FlowMqttExplorer } from './mqttExplorer';
import { editorHoldsFlowNodes, useMqttNodeUses } from './mqttExplorer/mqttNodes';
import { useRememberedOpen } from './mqttExplorer/useRememberedOpen';
import { useAuth } from '../../../../hooks/useAuth';
import { MQTT_EXPLORER_PERMISSION } from '../../../mqtt/explorer/permission';
import { useMqttDevicesGetAll, useMqttServersGetAll } from '@attraccess/react-query-client';
import { useOptionalFlowEditSession } from './editSession/flowEditSessionContext';
import editSessionDe from './editSession/de.json';
import editSessionEn from './editSession/en.json';

const edgeTypes = { 'attraccess-edge': EdgeWithDeleteButton };
const DELETE_KEYS = ['Backspace', 'Delete'];
// Every edge draws again when this object is a new one.
const defaultEdgeOptions = { style: { strokeWidth: 4 } };

interface Props {
  /** The saved nodes, undefined until they are loaded. */
  savedNodes: readonly unknown[] | undefined;
  isFlowError: boolean;
  isFlowLoading: boolean;
  saveFailed: boolean;
  isSaving: boolean;
  canSave: boolean;
  onSave: () => void;
  onExport: () => void;
  onImport: () => void;
}

/** The flow canvas with its toolbar, node catalog, log viewer and MQTT explorer; reads the owner from FlowProvider. */
export function FlowEditorCanvas(props: Readonly<Props>) {
  const { savedNodes, isFlowError, isFlowLoading, saveFailed, isSaving, canSave, onSave, onExport, onImport } = props;
  const { owner, nodes, edges, setNodes, onNodesChange, onEdgesChange, onConnect, flowNodeTypes, readOnly, testFlow } =
    useFlowContext();
  const editSession = useOptionalFlowEditSession();
  const { resolvedTheme } = useAppTheme();
  const { t } = useTranslations({ en, de });
  const { t: tEditSession } = useTranslations({ en: editSessionEn, de: editSessionDe });
  const { t: tNodeTranslations } = useTranslations({ de: nodesDeTranslations, en: nodesEnTranslations });
  const mousePosRef = useRef<{ x: number; y: number } | null>(null);
  const nodeCatalogRef = useRef<NodeCatalogHandle>(null);
  // React Flow warns (#002) when node type keys change after it mounts, and draws default nodes (#003) for types it
  // does not know yet. So the canvas mounts once the schemas are in; until then the loading overlay covers it.
  const nodeSchemasPending = !useNodeSchemasSettled(owner);
  const showLoading = isFlowLoading || nodeSchemasPending;
  const { toolbarRef, onMove, fitViewOptions } = useToolbarFitPadding();
  const { layout, addStartNode } = useFlowLayoutActions(fitViewOptions);
  const { onDragOver, onDropNode } = useFlowNodeDrop();
  const { flowIsRunning, confettiEnabled, setConfettiEnabled } = useFlowRunFeedback();
  const { interactionMode, setInteractionMode, panOnDrag, selectionOnDrag } = useCanvasInteractionMode();
  useFlowKeyboardShortcuts(mousePosRef);
  const edgesWithCorrectType = useMemo(
    () => edges.map((edge) => ({ ...edge, type: edge.type ?? 'attraccess-edge', animated: flowIsRunning })),
    [edges, flowIsRunning],
  );
  const { hasPermission } = useAuth();
  const canUseMqttExplorer = hasPermission(MQTT_EXPLORER_PERMISSION);
  const { data: mqttServers } = useMqttServersGetAll({}, undefined, { enabled: canUseMqttExplorer });
  const [mqttExplorerOpen, setMqttExplorerOpen] = useRememberedOpen();
  const showMqttExplorer = canUseMqttExplorer && (mqttServers?.length ?? 0) > 0;
  // Stable props, so the explorer panel does not re-render on every canvas change (e.g. each drag frame).
  const mqttExplorerToggleRef = useRef<HTMLButtonElement>(null);
  const closeMqttExplorer = useCallback(() => setMqttExplorerOpen(false), [setMqttExplorerOpen]);
  const { data: customDevices, isLoading: devicesPending } = useMqttDevicesGetAll({}, undefined, {
    enabled: showMqttExplorer,
  });
  const mqttNodes = useMqttNodeUses(nodes, customDevices);

  return (
    <div className="h-full w-full flex flex-col">
      <div className="flex flex-row w-full flex-1 min-h-0 rounded-lg overflow-hidden border border-border">
        {!readOnly && (
          <NodeCatalogPanel
            ref={nodeCatalogRef}
            owner={owner}
            onSelect={addStartNode}
            tNodeTranslations={tNodeTranslations}
          />
        )}
        <div
          className="flex-1 h-full relative"
          onMouseMove={(e) => {
            mousePosRef.current = { x: e.clientX, y: e.clientY };
          }}
        >
          {!nodeSchemasPending && (
            // The rectangle of a box selection lies below the cards: above them it hides them and takes the clicks of
            // the edges' delete buttons.
            <ReactFlow
              className="[--xy-background-color:var(--background)] [--xy-background-pattern-color:var(--border)]
              [--xy-edge-stroke:var(--muted)] [--xy-edge-stroke-selected:var(--accent)]
              [--xy-connectionline-stroke:var(--accent)]
              [--xy-handle-background-color:var(--foreground)] [--xy-handle-border-color:var(--surface)]
              [--xy-controls-button-background-color:var(--surface)] [--xy-controls-button-background-color-hover:var(--surface-secondary)]
              [--xy-controls-button-color:var(--foreground)] [--xy-controls-button-color-hover:var(--foreground)]
              [--xy-controls-button-border-color:var(--border)] [--xy-controls-box-shadow:var(--surface-shadow)]
              [--xy-selection-background-color:var(--accent-soft)] [--xy-selection-border:1px_dotted_var(--accent)]
              [&_.react-flow\_\_nodesselection]:z-[1]!"
              nodes={nodes}
              edges={edgesWithCorrectType}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              // View-only: nodes can be selected and opened, but not moved, connected, dropped or deleted.
              nodesDraggable={!readOnly}
              nodesConnectable={!readOnly}
              edgesReconnectable={!readOnly}
              onDrop={readOnly ? undefined : onDropNode}
              onDragOver={readOnly ? undefined : onDragOver}
              selectionOnDrag={selectionOnDrag}
              panOnDrag={panOnDrag}
              selectionMode={SelectionMode.Partial}
              deleteKeyCode={readOnly ? null : DELETE_KEYS}
              multiSelectionKeyCode="Shift"
              forceColorMode={resolvedTheme}
              fitView
              fitViewOptions={fitViewOptions}
              onMove={onMove}
              // Version 13 raises selected edges by default; version 12 did not.
              elevateEdgesOnSelect={false}
              // ponytail: fixed floor, derive it from the graph bounding box if 0.02 ever bites.
              // React Flow's default minZoom of 0.5 clamps fitView on flows taller than the pane,
              // which then centres on the bounding box and parks the viewport in a gap between
              // nodes - the canvas looks empty even though every node is rendered.
              minZoom={0.02}
              defaultEdgeOptions={defaultEdgeOptions}
              nodeTypes={flowNodeTypes}
              edgeTypes={edgeTypes}
            >
              <Controls fitViewOptions={fitViewOptions} />
              <FlowNodeQuerySelection
                key={flowOwnerKey(owner)}
                nodes={nodes}
                setNodes={setNodes}
                fitViewOptions={fitViewOptions}
              />
              <Background variant={BackgroundVariant.Dots} gap={12} size={1} />

              <Panel ref={toolbarRef} position="top-right" className="flex flex-row flex-wrap gap-2">
                <ButtonGroup>
                  <Button
                    isIconOnly
                    variant={interactionMode === 'pan' ? 'primary' : 'ghost'}
                    onPress={() => setInteractionMode('pan')}
                    aria-label={t('actions.modePan')}
                    aria-pressed={interactionMode === 'pan'}
                  >
                    <HandIcon />
                  </Button>
                  <Button
                    isIconOnly
                    variant={interactionMode === 'select' ? 'primary' : 'ghost'}
                    onPress={() => setInteractionMode('select')}
                    aria-label={t('actions.modeSelect')}
                    aria-pressed={interactionMode === 'select'}
                  >
                    <BoxSelectIcon />
                  </Button>
                </ButtonGroup>
                {editSession?.mode === 'edit' && (
                  <Button
                    variant="secondary"
                    onPress={() => void testFlow()}
                    isPending={editSession.isStartingTest}
                    isDisabled={isFlowLoading}
                    data-cy="flow-test-start"
                  >
                    <FlaskConicalIcon />
                    {tEditSession('test.start')}
                  </Button>
                )}
                {!readOnly && (
                  <Button
                    isIconOnly
                    isPending={isSaving}
                    onPress={onSave}
                    isDisabled={!canSave}
                    variant={saveFailed ? 'danger-soft' : canSave ? 'primary' : 'secondary'}
                    aria-label={t('actions.save')}
                  >
                    <SaveIcon />
                  </Button>
                )}
                <Button
                  isIconOnly
                  onPress={onImport}
                  aria-label={t('actions.import')}
                  isDisabled={isFlowLoading || readOnly}
                >
                  <UploadIcon />
                </Button>
                <Button isIconOnly onPress={onExport} aria-label={t('actions.export')} isDisabled={isFlowLoading}>
                  <DownloadIcon />
                </Button>
                <LogViewer confettiEnabled={confettiEnabled} onConfettiEnabledChange={setConfettiEnabled}>
                  {(open) => (
                    <Button isIconOnly onPress={open} aria-label={t('actions.logs')}>
                      <LogsIcon />
                    </Button>
                  )}
                </LogViewer>

                <VariablesModal owner={owner}>
                  {(open) => (
                    <Button isIconOnly onPress={open} aria-label={t('actions.variables')}>
                      <BracesIcon />
                    </Button>
                  )}
                </VariablesModal>

                {showMqttExplorer && (
                  <Button
                    ref={mqttExplorerToggleRef}
                    isIconOnly
                    // Closed it looks like its neighbours; open it stands out as switched on.
                    variant={mqttExplorerOpen ? 'outline' : undefined}
                    onPress={() => setMqttExplorerOpen(!mqttExplorerOpen)}
                    aria-label={t('actions.mqttExplorer')}
                    aria-pressed={mqttExplorerOpen}
                    data-cy="flow-mqtt-explorer-toggle"
                  >
                    <RadioTowerIcon />
                  </Button>
                )}

                <Button
                  isIconOnly
                  onPress={layout}
                  aria-label={t('actions.layout')}
                  isDisabled={isFlowLoading || readOnly}
                >
                  <LayoutGridIcon />
                </Button>
                <Button
                  isIconOnly
                  variant="primary"
                  onPress={() => nodeCatalogRef.current?.open()}
                  aria-label={t('actions.addNode')}
                  className="md:hidden"
                  isDisabled={isFlowLoading || readOnly}
                >
                  <PlusIcon />
                </Button>
              </Panel>
            </ReactFlow>
          )}
          {(showLoading || (isFlowError && !savedNodes)) && (
            <div
              className="absolute inset-0 z-10 flex items-center justify-center bg-background/60 backdrop-blur-sm"
              role={isFlowError ? 'alert' : 'status'}
              aria-live="polite"
              aria-label={isFlowError ? t('loadError') : t('loading')}
              aria-busy={showLoading}
            >
              {isFlowError ? (
                <p className="text-danger text-sm text-center px-4">{t('loadError')}</p>
              ) : (
                <Spinner size="lg" />
              )}
            </div>
          )}
        </div>
        {showMqttExplorer && (
          <FitViewOptionsContext.Provider value={fitViewOptions}>
            <FlowMqttExplorer
              isOpen={mqttExplorerOpen}
              onClose={closeMqttExplorer}
              mqttNodes={mqttNodes}
              returnFocusRef={mqttExplorerToggleRef}
              nodesReady={
                !devicesPending &&
                editorHoldsFlowNodes({ isError: isFlowError, savedNodes, editorNodeCount: nodes.length })
              }
            />
          </FitViewOptionsContext.Provider>
        )}
      </div>
    </div>
  );
}
