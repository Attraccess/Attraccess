import { useEffect, useState } from 'react';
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

/** The canvas of a flow, or the repair screen for a stopped flow and for a file that cannot be imported. */
export function FlowEditorContent({ stopped }: Readonly<{ stopped: StoppedFlowDto | null }>) {
  const { owner, nodes, edges } = useFlowContext();
  const [rejectedFile, setRejectedFile] = useState<CheckedDocument | null>(null);
  // A stopped flow shows its canvas once a repaired version is on it. Saving that version ends the stop.
  const [repaired, setRepaired] = useState<FlowDocumentCanvasDto | null>(null);
  const data = useFlowCanvasData({ onFileRejected: setRejectedFile });

  const isStopped = stopped !== null;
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

  const guard = <FlowUnsavedChangesGuard isDirty={data.flowHasChanged} />;
  if (rejectedFile) {
    return (
      <>
        {guard}
        <RejectedFileRepair
          owner={owner}
          file={rejectedFile}
          onClose={() => setRejectedFile(null)}
          onShowOnCanvas={showRepairedFile}
        />
      </>
    );
  }

  const hasEdits =
    repaired !== null && (nodesHaveChanged(repaired.nodes, nodes) || edgesHaveChanged(repaired.edges, edges));
  return (
    <>
      {guard}
      {stopped && (
        // Stays while the canvas is shown: the way back leads to the text as it was pasted.
        <div className="h-full" hidden={repaired !== null}>
          <StoppedFlowRepair owner={owner} stopped={stopped} onShowOnCanvas={showRepairedFlow} />
        </div>
      )}
      {(!stopped || repaired) && (
        <div className="flex h-full flex-col gap-2">
          {stopped && <UnsavedRepairBanner hasEdits={hasEdits} onBack={() => setRepaired(null)} />}
          <div className="min-h-0 flex-1">
            <FlowEditorCanvas
              savedNodes={data.originalFlowData?.nodes}
              isFlowError={data.isFlowError}
              isFlowLoading={data.isFlowLoading}
              saveFailed={data.saveFailed}
              isSaving={data.isSaving}
              canSave={data.flowHasChanged || isStopped}
              onSave={data.save}
              onExport={data.handleExport}
              onImport={data.handleImportClick}
            />
          </div>
        </div>
      )}
    </>
  );
}
