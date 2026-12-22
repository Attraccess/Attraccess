import { useEffect, useState } from 'react';
import type { EditorBridge } from './editorBridge';
import type { FlowDocumentCanvasDto, StoppedFlowDto } from '@attraccess/react-query-client';
import { edgesHaveChanged, nodesHaveChanged } from './canvas/flowComparison';
import { useFlowCanvasData } from './canvas/useFlowCanvasData';
import { useFlowContext } from './context/index';
import { FlowEditorCanvas } from './FlowEditorCanvas';
import { FlowUnsavedChangesGuard } from './FlowUnsavedChangesGuard';
import type { CheckedDocument } from './repair/flowDocument';
import { RejectedFileRepair } from './repair/RejectedFileRepair';
import { StoppedFlowRepair } from './repair/StoppedFlowRepair';
import { UnsavedRepairBanner } from './repair/UnsavedRepairBanner';
import { FlowTestCard } from './editSession/FlowTestCard';

/** The canvas of a flow, or the repair screen for a stopped flow and for a file that cannot be imported. */
export function FlowEditorContent({
  stopped,
  bridge,
}: Readonly<{ stopped: StoppedFlowDto | null; bridge?: EditorBridge }>) {
  const { owner, nodes, edges } = useFlowContext();
  const [rejectedFile, setRejectedFile] = useState<CheckedDocument | null>(null);
  // A stopped flow shows its canvas once a repaired version is on it. Saving that version ends the stop.
  const [repaired, setRepaired] = useState<FlowDocumentCanvasDto | null>(null);
  const [hasRepairText, setHasRepairText] = useState(false);
  const [hasFileText, setHasFileText] = useState(false);
  const data = useFlowCanvasData({ onFileRejected: setRejectedFile });

  const isStopped = stopped !== null;
  // The page switches the editor mode: it asks whether there is something to save first, and saves it.
  const { flowHasChanged, saveAsync } = data;
  useEffect(() => {
    if (!bridge) return;
    bridge.current = {
      isDirty: flowHasChanged,
      save: () => saveAsync({ repairsStoppedFlow: false }).then(() => undefined),
    };
    return () => {
      bridge.current = null;
    };
  }, [bridge, flowHasChanged, saveAsync]);
  useEffect(() => {
    if (!isStopped) setRepaired(null);
  }, [isStopped]);

  const showRepairedFile = (file: CheckedDocument) => {
    data.importCanvas(file);
    setRejectedFile(null);
  };
  const showRepairedFlow = ({ canvas, problems }: CheckedDocument) => {
    if (!canvas) return;
    data.loadCanvas(canvas, problems);
    setRepaired(canvas);
  };

  const backToRepair = () => {
    data.resetCanvas();
    setRepaired(null);
  };

  // Pasted text whose version is on the canvas is covered by the changes there.
  const hasUnsavedText = hasFileText || (hasRepairText && repaired === null);
  const hasEdits =
    repaired !== null && (nodesHaveChanged(repaired.nodes, nodes) || edgesHaveChanged(repaired.edges, edges));
  return (
    <>
      <FlowUnsavedChangesGuard isDirty={data.flowHasChanged || hasUnsavedText} />
      {stopped && (
        // Stays while the canvas or a rejected file is shown: the way back leads to the text as it was pasted.
        <div className="h-full" hidden={repaired !== null || rejectedFile !== null}>
          <StoppedFlowRepair
            owner={owner}
            stopped={stopped}
            onShowOnCanvas={showRepairedFlow}
            onHasPastedText={setHasRepairText}
            onDiscarded={data.resetCanvas}
          />
        </div>
      )}
      {rejectedFile && (
        <RejectedFileRepair
          owner={owner}
          file={rejectedFile}
          hasPastedText={hasFileText}
          onClose={() => setRejectedFile(null)}
          onShowOnCanvas={showRepairedFile}
          onHasPastedText={setHasFileText}
        />
      )}
      {!rejectedFile && (!stopped || repaired) && (
        <div className="flex h-full flex-col gap-2">
          {stopped && <UnsavedRepairBanner hasEdits={hasEdits} onBack={backToRepair} />}
          <FlowTestCard />
          <div className="min-h-0 flex-1">
            <FlowEditorCanvas
              savedNodes={data.originalFlowData?.nodes}
              isFlowError={data.isFlowError}
              isFlowLoading={data.isFlowLoading}
              saveFailed={data.saveFailed}
              isSaving={data.isSaving}
              canSave={data.flowHasChanged || isStopped}
              onSave={() => data.save({ repairsStoppedFlow: isStopped && repaired !== null })}
              onExport={data.handleExport}
              onImport={data.handleImportClick}
            />
          </div>
        </div>
      )}
    </>
  );
}
